// Unit tests of the M2.6 services (ADR 0025) with in-memory fakes: the rules each service checks
// before it touches the database. The database paths are covered by the integration tests.
import { describe, expect, it } from 'vitest';
import { DomainError } from '../../src/common/domain-error';
import type { PrismaService, TenantTx } from '../../src/infra/prisma.service';
import type { PaymentGateway } from '../../src/modules/billing';
import type { PublicCatalogService } from '../../src/modules/catalog/public-catalog.service';
import type { NotificationsService } from '../../src/modules/notifications';
import type { ShopsService } from '../../src/modules/shops/shops.service';
import { DnsTxtResolver, DomainsService } from '../../src/modules/shops/domains.service';
import { BuyerService } from '../../src/modules/storefront/buyer.service';
import { DirectoryService } from '../../src/modules/storefront/directory.service';
import { OrdersService } from '../../src/modules/storefront/orders.service';
import { TryonHistoryService } from '../../src/modules/tryon/tryon-history.service';
import { testEnv } from '../helpers/env';

type Status = 'DRAFT' | 'ACTIVE' | 'SUSPENDED';

function shopOf(status: Status = 'ACTIVE', checkoutEnabled = true) {
  return { id: 's1', slug: 'boutique', name: 'فروشگاه', status, checkoutEnabled };
}

function shopsWith(shop: ReturnType<typeof shopOf> | null): ShopsService {
  return {
    findBySlug: (slug: string) => Promise.resolve(shop && slug === shop.slug ? shop : null),
    byId: () => Promise.resolve(shop),
    createdAt: () => Promise.resolve(new Date('2026-01-01T00:00:00Z')),
  } as unknown as ShopsService;
}

function prismaWith(tx: unknown, client: unknown = {}): PrismaService {
  return {
    forShop: <T>(_shopId: string, fn: (t: TenantTx) => Promise<T>) => fn(tx as TenantTx),
    unscoped: () => client,
    client,
  } as unknown as PrismaService;
}

const errorCode = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (err) {
    if (err instanceof DomainError) return err.code;
    throw err;
  }
  return 'NO_ERROR';
};

// ---------- OrdersService ----------

function orders(opts: {
  shop?: ReturnType<typeof shopOf> | null;
  facilitator?: string;
  orderable?: boolean;
  ratings?: { count: number; avg: number | null };
}) {
  const lineCalls: { quantity: number }[][] = [];
  const tx = {
    shopRating: {
      aggregate: () =>
        Promise.resolve({
          _count: { _all: opts.ratings?.count ?? 0 },
          _avg: { stars: opts.ratings?.avg ?? null },
        }),
    },
  };
  const catalog = {
    orderLines: (
      _tx: unknown,
      _shopId: string,
      lines: { variantId: string; quantity: number }[],
    ) => {
      lineCalls.push(lines);
      return Promise.resolve(
        lines.map((l) => ({
          ...l,
          productId: 'p1',
          unitPriceRial: 1_000_000n,
          orderable: opts.orderable ?? true,
        })),
      );
    },
  } as unknown as PublicCatalogService;
  const service = new OrdersService(
    testEnv(),
    prismaWith(tx),
    shopsWith(opts.shop === undefined ? shopOf() : opts.shop),
    catalog,
    {} as unknown as NotificationsService,
    { name: opts.facilitator ?? 'fake' } as PaymentGateway,
  );
  return { service, tx: tx as unknown as TenantTx, lineCalls };
}

const body = (
  payment: 'ARRANGE' | 'ONLINE',
  items = [{ productId: 'p1', variantId: 'v1', quantity: 1 }],
) => ({
  recipientName: 'گیرنده',
  phone: '+989121112233',
  province: 'تهران',
  city: 'تهران',
  address: 'نشانی کامل آزمون',
  postalCode: '1234567890',
  note: null,
  payment,
  items,
  adviceArm: null,
});

describe('OrdersService (M2.6)', () => {
  it('refuses a missing or inactive shop and a shop without checkout', async () => {
    expect(
      await errorCode(orders({ shop: null }).service.create('u1', 'boutique', body('ARRANGE'))),
    ).toBe('SHOP_NOT_FOUND');
    expect(
      await errorCode(
        orders({ shop: shopOf('SUSPENDED') }).service.create('u1', 'boutique', body('ARRANGE')),
      ),
    ).toBe('SHOP_NOT_FOUND');
    expect(
      await errorCode(
        orders({ shop: shopOf('ACTIVE', false) }).service.create('u1', 'boutique', body('ARRANGE')),
      ),
    ).toBe('ORDER_CHECKOUT_DISABLED');
  });

  it('refuses an online payment when the facilitator is off', async () => {
    const { service } = orders({ facilitator: 'none' });
    expect(service.onlinePayment).toBe(false);
    expect(await errorCode(service.create('u1', 'boutique', body('ONLINE')))).toBe(
      'ORDER_PAYMENT_UNAVAILABLE',
    );
  });

  it('merges repeated lines and caps the merged quantity before reading prices', async () => {
    const { service, lineCalls } = orders({});
    const line = { productId: 'p1', variantId: 'v1', quantity: 3 };
    expect(await errorCode(service.create('u1', 'boutique', body('ARRANGE', [line, line])))).toBe(
      'VALIDATION_FAILED',
    );
    expect(lineCalls).toHaveLength(0);
  });

  it('refuses unavailable lines', async () => {
    const { service } = orders({ orderable: false });
    expect(await errorCode(service.create('u1', 'boutique', body('ARRANGE')))).toBe(
      'ORDER_ITEM_UNAVAILABLE',
    );
  });

  it('shows no rating average below three ratings', async () => {
    const two = orders({ ratings: { count: 2, avg: 5 } });
    expect(await two.service.ratingOf(two.tx, 's1')).toEqual({ count: 2, average: null });
    const three = orders({ ratings: { count: 3, avg: 4.333 } });
    expect(await three.service.ratingOf(three.tx, 's1')).toEqual({ count: 3, average: 4.3 });
  });
});

// ---------- DomainsService ----------

function domains(rows: { hostname: string; verifiedAt: Date | null; shopId: string }[] = []) {
  const client = {
    shopDomain: {
      findUnique: ({ where }: { where: { hostname: string } }) =>
        Promise.resolve(rows.find((r) => r.hostname === where.hostname) ?? null),
    },
  };
  return new DomainsService(
    testEnv({ STOREFRONT_ROOT_DOMAIN: 'stylist.test', PUBLIC_SITE_URL: 'https://app.platform.ir' }),
    prismaWith({}, client),
    shopsWith(shopOf()),
    new DnsTxtResolver(), // not called: put and resolve read no DNS
  );
}

describe('DomainsService (M2.6)', () => {
  it('never lets a shop claim a platform host', async () => {
    const service = domains();
    for (const host of ['stylist.test', 'x.stylist.test', 'app.platform.ir', 'a.app.platform.ir']) {
      expect(await errorCode(service.put('s1', host))).toBe('DOMAIN_INVALID');
    }
  });

  it('resolves subdomains of visible shops and verified custom domains only', async () => {
    const service = domains([
      { hostname: 'shop.example.com', verifiedAt: new Date(), shopId: 's1' },
      { hostname: 'new.example.com', verifiedAt: null, shopId: 's1' },
    ]);
    expect(await service.resolve('boutique.stylist.test')).toEqual({ slug: 'boutique' });
    expect(await service.resolve('shop.example.com')).toEqual({ slug: 'boutique' });
    expect(await errorCode(service.resolve('www.stylist.test'))).toBe('NOT_FOUND');
    expect(await errorCode(service.resolve('new.example.com'))).toBe('NOT_FOUND');
    expect(await errorCode(service.resolve('other.stylist.test'))).toBe('NOT_FOUND');
  });
});

// ---------- BuyerService, TryonHistoryService, DirectoryService ----------

describe('BuyerService (M2.6)', () => {
  it('adds to the wishlist only from an ACTIVE shop', async () => {
    const service = new BuyerService(prismaWith({}), shopsWith(shopOf('SUSPENDED')), {} as never);
    expect(await errorCode(service.wishlistAdd('u1', 'boutique', 'p1'))).toBe('SHOP_NOT_FOUND');
  });

  it('deletes only the caller’s size profile', async () => {
    const wheres: unknown[] = [];
    const client = {
      buyerSizeProfile: {
        deleteMany: ({ where }: { where: unknown }) => {
          wheres.push(where);
          return Promise.resolve({ count: 1 });
        },
      },
    };
    const service = new BuyerService(prismaWith({}, client), shopsWith(null), {} as never);
    await service.deleteSizeProfile('u1');
    expect(wheres).toEqual([{ userId: 'u1' }]);
  });
});

describe('TryonHistoryService (M2.6)', () => {
  it('links nothing without a session and never takes another buyer’s session', async () => {
    const calls: unknown[] = [];
    const client = {
      shopperSession: {
        updateMany: (args: unknown) => {
          calls.push(args);
          return Promise.resolve({ count: 0 });
        },
      },
    };
    const service = new TryonHistoryService(
      testEnv(),
      prismaWith({}, client),
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    expect(await service.claim('u1', null)).toEqual({ linked: false });
    expect(calls).toHaveLength(0);
    expect(await service.claim('u1', 'sess-1')).toEqual({ linked: false });
    expect(calls).toEqual([
      { where: { id: 'sess-1', OR: [{ userId: null }, { userId: 'u1' }] }, data: { userId: 'u1' } },
    ]);
  });
});

describe('DirectoryService (M2.6)', () => {
  it('has no public profile for a shop that is not ACTIVE', async () => {
    const service = new DirectoryService(
      prismaWith({}),
      shopsWith(shopOf('DRAFT')),
      {} as never,
      {} as never,
    );
    expect(await errorCode(service.profile('boutique'))).toBe('SHOP_NOT_FOUND');
  });
});
