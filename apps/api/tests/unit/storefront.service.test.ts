import { describe, expect, it } from 'vitest';
import type { PrismaService, TenantTx } from '../../src/infra/prisma.service';
import type { PublicCatalogService } from '../../src/modules/catalog/public-catalog.service';
import type { ChannelsService } from '../../src/modules/shops/channels.service';
import type { ShopsService } from '../../src/modules/shops/shops.service';
import { OrderIntentsService } from '../../src/modules/storefront/order-intents.service';
import { StorefrontService } from '../../src/modules/storefront/storefront.service';
import { testEnv } from '../helpers/env';
import { MemoryRedis } from '../helpers/memory-redis';

type ShopStatus = 'DRAFT' | 'ACTIVE' | 'SUSPENDED';

function setup(status: ShopStatus = 'ACTIVE', env: Record<string, string> = {}) {
  const shop = {
    id: 's1',
    slug: 'shop',
    market: 'IR',
    name: 'فروشگاه',
    logoUrl: null,
    brandColor: null,
    bio: 'بیو',
    city: null,
    status,
    showAiBadgeOnProductPhotos: true,
  };
  const intents: Record<string, unknown>[] = [];
  const scoped: string[] = [];
  const calls: string[] = [];
  const tx = {
    orderIntent: {
      create: ({ data }: { data: Record<string, unknown> }) => {
        intents.push(data);
        return Promise.resolve({ id: `oi${String(intents.length)}` });
      },
    },
  };
  const prisma = {
    forShop: <T>(shopId: string, fn: (t: TenantTx) => Promise<T>) => {
      scoped.push(shopId);
      return fn(tx as unknown as TenantTx);
    },
  } as unknown as PrismaService;
  const shops = {
    findBySlug: (slug: string) => Promise.resolve(slug === 'shop' ? shop : null),
  } as unknown as ShopsService;
  const channels = {
    list: () =>
      Promise.resolve([
        {
          id: 'c1',
          type: 'WHATSAPP',
          value: '989121234567',
          enabled: true,
          position: 0,
          link: 'https://wa.me/989121234567',
        },
        {
          id: 'c2',
          type: 'TELEGRAM',
          value: 'shop_tg',
          enabled: false,
          position: 1,
          link: 'https://t.me/shop_tg',
        },
      ]),
  } as unknown as ChannelsService;
  const catalog = {
    facets: () => Promise.resolve({ categories: [], colors: ['آبی'], sizes: ['M'] }),
    list: () => Promise.resolve({ items: [], nextCursor: null }),
    get: (_tx: unknown, _shopId: string, id: string, showAiBadge: boolean) => {
      calls.push(`get:${id}:${String(showAiBadge)}`);
      return Promise.resolve({ id });
    },
    sitemap: () => Promise.resolve([]),
    assertOrderable: (_tx: unknown, _shopId: string, productId: string) => {
      calls.push(`orderable:${productId}`);
      if (productId === 'draft') return Promise.reject(new Error('PRODUCT_NOT_FOUND'));
      return Promise.resolve({ priceRial: 12_000_000n });
    },
  } as unknown as PublicCatalogService;
  const redis = new MemoryRedis();
  // M2.9: only search log 77 is a real recent search; every accrue call is kept.
  const accrued: Record<string, unknown>[] = [];
  const referrals = {
    checkRef: (raw: string | null) => Promise.resolve(raw === '77' ? 77n : null),
    accrue: (_tx: unknown, click: Record<string, unknown>) => {
      accrued.push(click);
      return Promise.resolve(null);
    },
  };
  const service = new StorefrontService(
    testEnv(env),
    prisma,
    redis,
    shops,
    channels,
    catalog,
    new OrderIntentsService(prisma),
    { track: () => Promise.resolve(), trackClient: () => Promise.resolve(0) } as never,
    { record: () => Promise.resolve({ id: 'f1' }) } as never,
    { onlinePayment: false } as never,
    referrals as never,
    { get: (_k: string, _s: unknown, fallback: unknown) => Promise.resolve(fallback) } as never,
  );
  return { service, intents, scoped, calls, redis, accrued };
}

const body = {
  shopSlug: 'shop',
  productId: 'p1',
  variantId: null,
  channel: 'WHATSAPP' as const,
  afterTryOn: false,
  imageArm: null,
  searchLogId: null,
  fitToken: null,
  sizeAdvice: null,
};

describe('StorefrontService — shop visibility (Decision Q72)', () => {
  it('an ACTIVE shop shows its enabled channels only, and its facets', async () => {
    const { service, scoped } = setup();
    const shop = await service.shop('SHOP');
    expect(shop).toMatchObject({ status: 'ACTIVE', name: 'فروشگاه', colors: ['آبی'] });
    expect(shop.channels.map((c) => c.type)).toEqual(['WHATSAPP']);
    expect(scoped).toEqual(['s1']);
  });

  it('a DRAFT shop and an unknown slug are SHOP_NOT_FOUND', async () => {
    await expect(setup('DRAFT').service.shop('shop')).rejects.toMatchObject({
      code: 'SHOP_NOT_FOUND',
    });
    await expect(setup().service.shop('nope')).rejects.toMatchObject({ code: 'SHOP_NOT_FOUND' });
  });

  it('a SUSPENDED shop shows its name only: no channels, products or orders', async () => {
    const { service } = setup('SUSPENDED');
    await expect(service.shop('shop')).resolves.toMatchObject({
      status: 'SUSPENDED',
      channels: [],
      categories: [],
    });
    await expect(service.products('shop', { sort: 'newest', limit: 24 })).rejects.toMatchObject({
      code: 'SHOP_NOT_FOUND',
    });
    await expect(service.product('shop', 'p1')).rejects.toMatchObject({ code: 'SHOP_NOT_FOUND' });
    await expect(service.orderIntent(body, '1.2.3.4')).rejects.toMatchObject({
      code: 'SHOP_NOT_FOUND',
    });
  });

  it('passes the seller’s AI badge choice to the product view (Decision Q10)', async () => {
    const { service, calls } = setup();
    await service.product('shop', 'p9');
    expect(calls).toEqual(['get:p9:true']);
  });
});

describe('StorefrontService — order intents', () => {
  it('stores only the click: shop, product, variant, channel and try-on flag', async () => {
    const { service, intents } = setup();
    await expect(service.orderIntent(body, '1.2.3.4')).resolves.toEqual({ id: 'oi1' });
    expect(intents).toEqual([
      {
        shopId: 's1',
        productId: 'p1',
        variantId: null,
        channel: 'WHATSAPP',
        afterTryOn: false,
        fitToken: null,
        sessionId: null,
        adviceSize: null,
        adviceConfidence: null,
        imageArm: null,
        searchLogId: null,
      },
    ]);
  });

  it('M2.9: a click from a confirmed search is recorded with it and passed on with the price', async () => {
    const { service, intents, accrued } = setup();
    await service.orderIntent({ ...body, searchLogId: '77' }, '1.2.3.4');
    expect(intents[0]).toMatchObject({ searchLogId: 77n });
    expect(accrued).toEqual([
      {
        shopId: 's1',
        orderIntentId: 'oi1',
        productId: 'p1',
        searchLogId: 77n,
        priceRial: 12_000_000n,
      },
    ]);
  });

  it('M2.9: an unknown or old search id is an ordinary click (not counted, not charged)', async () => {
    const { service, intents, accrued } = setup();
    await expect(service.orderIntent({ ...body, searchLogId: '78' }, '1.2.3.4')).resolves.toEqual({
      id: 'oi1',
    });
    expect(intents[0]).toMatchObject({ searchLogId: null });
    expect(accrued).toEqual([]);
  });

  it('rejects a channel the shop has not enabled', async () => {
    const { service, intents } = setup();
    await expect(
      service.orderIntent({ ...body, channel: 'TELEGRAM' }, '1.2.3.4'),
    ).rejects.toMatchObject({ code: 'ORDER_CHANNEL_UNAVAILABLE' });
    await expect(
      service.orderIntent({ ...body, channel: 'BALE' }, '1.2.3.4'),
    ).rejects.toMatchObject({ code: 'ORDER_CHANNEL_UNAVAILABLE' });
    expect(intents).toHaveLength(0);
  });

  it('refuses a product that is not orderable, without writing', async () => {
    const { service, intents } = setup();
    await expect(service.orderIntent({ ...body, productId: 'draft' }, '1.2.3.4')).rejects.toThrow();
    expect(intents).toHaveLength(0);
  });

  it('rate-limits per IP and keys Redis with an HMAC, never the IP itself', async () => {
    const { service, redis } = setup('ACTIVE', { ORDER_INTENT_LIMIT_PER_IP: '2' });
    await service.orderIntent(body, '5.6.7.8');
    await service.orderIntent(body, '5.6.7.8');
    await expect(service.orderIntent(body, '5.6.7.8')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
    await expect(service.orderIntent(body, '9.9.9.9')).resolves.toBeDefined();
    const keys = redis.keys();
    expect(keys.some((k) => k.includes('5.6.7.8'))).toBe(false);
    expect(keys.every((k) => /^order-intent:ip:[0-9a-f]{64}$/.test(k))).toBe(true);
  });
});
