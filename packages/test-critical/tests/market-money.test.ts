// Critical test — M3.7 (ADR 0035): money across markets (CLAUDE.md rule 4, generalised).
// - a shop outside Iran never takes an online payment, a buyer try-on or a price feed, and never
//   buys credits through the rial gateway: the API refuses and the database refuses;
// - a converted price is display only: BigInt, exact, and round-trips within one base unit;
// - a market is entered only when enabled, and is locked once the shop has a product.
import {
  CURRENCIES,
  type Currency,
  MARKETS,
  type TestApi,
  convertMoney,
  marketAllows,
  startTestApi,
} from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

let api: TestApi;
let db: PrismaClient;
const stamp = String(Date.now()).slice(-7);

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

async function shopOf(market: string) {
  return db.shop.create({
    data: { slug: `crit-mkt-${market.toLowerCase()}-${stamp}`, name: 'بازار', market },
  });
}

describe('money across markets', () => {
  it('the database refuses payment, buyer try-on and feeds for every market but Iran', async () => {
    for (const market of MARKETS.filter((m) => m !== 'IR')) {
      const shop = await shopOf(market);
      for (const field of ['checkoutEnabled', 'tryOnEnabled', 'feedExportEnabled'] as const) {
        await expect(
          db.shop.update({ where: { id: shop.id }, data: { [field]: true } }),
        ).rejects.toThrow(/shops_market_features_check/);
      }
      expect(marketAllows(market, 'CHECKOUT')).toBe(false);
      expect(marketAllows(market, 'CREDIT_PURCHASE')).toBe(false);
    }
  });

  it('the API refuses a rial credit purchase and checkout for a shop outside Iran', async () => {
    const owner = await api.login('+989350002233');
    const created = await fetch(`${api.baseUrl}/v1/shops`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
      body: JSON.stringify({ name: 'Butik', slug: `crit-mkt-api-${stamp}` }),
    });
    const { id } = (await created.json()) as { id: string };
    await api.markets.setEnabled('TR', true, owner.userId, 'آزمون بحرانی');
    await api.markets.setShopMarket(id, 'TR', owner.userId, 'آزمون بحرانی');
    const pay = await fetch(`${api.baseUrl}/v1/shops/${id}/payments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${owner.token}`,
        'Idempotency-Key': `crit-mkt-${stamp}`,
      },
      body: JSON.stringify({ packageId: 'starter' }),
    });
    expect(pay.status).toBe(403);
    const checkout = await fetch(`${api.baseUrl}/v1/shops/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
      body: JSON.stringify({ checkoutEnabled: true }),
    });
    expect(checkout.status).toBe(403);
    const account = await db.creditAccount.findFirst({
      where: { shopId: id },
      select: { id: true },
    });
    expect(await db.payment.count({ where: { accountId: account?.id ?? 'none' } })).toBe(0);
  });

  it('a market not enabled is refused; a shop with a product is locked', async () => {
    const owner = await api.login('+989350002244');
    const shop = await shopOf('IR');
    await db.shopMember.create({ data: { shopId: shop.id, userId: owner.userId, role: 'OWNER' } });
    await api.markets.setEnabled('TJ', false, owner.userId, 'آزمون بحرانی');
    await expect(
      api.markets.setShopMarket(shop.id, 'TJ', owner.userId, 'آزمون'),
    ).rejects.toMatchObject({ code: 'MARKET_NOT_ENABLED' });
    await db.product.create({
      data: { shopId: shop.id, title: 'مانتو', categoryId: 'outer.manteau', gender: 'FEMALE' },
    });
    await api.markets.setEnabled('AF', true, owner.userId, 'آزمون بحرانی');
    await expect(
      api.markets.setShopMarket(shop.id, 'AF', owner.userId, 'آزمون'),
    ).rejects.toMatchObject({ code: 'MARKET_LOCKED' });
    expect((await db.shop.findUniqueOrThrow({ where: { id: shop.id } })).market).toBe('IR');
  });

  it('a display conversion is exact BigInt and round-trips within one base unit', () => {
    const rate = fc
      .tuple(fc.integer({ min: 1, max: 999_999 }), fc.integer({ min: 0, max: 999_999 }))
      .map(([w, f]) => `${String(w)}.${String(f).padStart(6, '0')}`);
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10n ** 15n }),
        fc.constantFrom(...CURRENCIES),
        fc.constantFrom(...CURRENCIES),
        rate,
        rate,
        (amount, from: Currency, to: Currency, r1, r2) => {
          const rates = {
            AFN: { rialPerUnit: r1, at: 'x' },
            TJS: { rialPerUnit: r2, at: 'x' },
            IQD: { rialPerUnit: r1, at: 'x' },
            TRY: { rialPerUnit: r2, at: 'x' },
          };
          const there = convertMoney(amount, from, to, rates);
          expect(typeof there).toBe('bigint');
          const back = convertMoney(there ?? 0n, to, from, rates);
          // Rounding to the coarser unit can lose up to one unit of it, measured in `from`.
          const unitOfTo = convertMoney(1n, to, from, rates) ?? 0n;
          const diff = (back ?? 0n) - amount;
          expect(diff < 0n ? -diff : diff).toBeLessThanOrEqual(unitOfTo + 1n);
        },
      ),
      { numRuns: 300 },
    );
  });
});
