// M4.2 (ADR 0037): closet service rules with fakes (purchases once, links only from the platform,
// the continue-or-stop metric).
import { describe, expect, it, vi } from 'vitest';
import { DomainError } from '../../src/common/domain-error';
import type { PrismaService } from '../../src/infra/prisma.service';
import type { SettingsService } from '../../src/infra/settings.service';
import type { AuditService } from '../../src/modules/audit';
import type { UsersService } from '../../src/modules/auth';
import type { CategoriesService, PublicCatalogService } from '../../src/modules/catalog';
import { ClosetService } from '../../src/modules/closet';
import type { VisualSearchService } from '../../src/modules/search';
import type { ShopsService } from '../../src/modules/shops';
import type { OrdersService, StorefrontService } from '../../src/modules/storefront';

interface Stored {
  id: string;
  userId: string;
  source: string;
  categoryId: string;
  slot: string | null;
  colorName: string;
  title: string;
  shopSlug: string | null;
  productId: string | null;
  orderItemId: string | null;
  createdAt: Date;
}

function make(opts: {
  enabled?: boolean;
  lines?: { orderItemId: string; productId: string }[];
  active?: [string[], string[]];
}) {
  const rows: Stored[] = [];
  let n = 0;
  const closetItem = {
    findMany: vi.fn(
      (q: { where: { userId?: string | { in: string[] }; orderItemId?: { in: string[] } } }) => {
        const uid = q.where.userId;
        return Promise.resolve(
          rows.filter(
            (r) =>
              (typeof uid === 'string' ? r.userId === uid : !uid || uid.in.includes(r.userId)) &&
              (!q.where.orderItemId || q.where.orderItemId.in.includes(r.orderItemId ?? '')),
          ),
        );
      },
    ),
    count: vi.fn(() => Promise.resolve(rows.length)),
    createMany: vi.fn((q: { data: Omit<Stored, 'id' | 'createdAt'>[] }) => {
      for (const d of q.data) rows.push({ ...d, id: `c${String(++n)}`, createdAt: new Date() });
      return Promise.resolve({ count: q.data.length });
    }),
    create: vi.fn((q: { data: Omit<Stored, 'id' | 'createdAt' | 'orderItemId'> }) => {
      const r = { ...q.data, orderItemId: null, id: `c${String(++n)}`, createdAt: new Date() };
      rows.push(r);
      return Promise.resolve(r);
    }),
    deleteMany: vi.fn(() => Promise.resolve({ count: 0 })),
  };
  const service = new ClosetService(
    {
      client: { closetItem },
      forShop: (_id: string, fn: (tx: unknown) => unknown) => fn({}),
    } as unknown as PrismaService,
    {
      raw: () => Promise.resolve(opts.enabled ?? true),
      set: vi.fn(),
    } as unknown as SettingsService,
    {
      deliveredLines: () =>
        Promise.resolve(
          (opts.lines ?? []).map((l) => ({
            ...l,
            shopId: 's1',
            shopSlug: 'holiday',
            title: 'پیراهن',
            colorName: 'سفید',
          })),
        ),
    } as unknown as OrdersService,
    {
      product: () => Promise.reject(new DomainError('PRODUCT_NOT_FOUND')),
    } as unknown as StorefrontService,
    {
      categoriesOf: () => Promise.resolve(new Map([['p1', 'top.shirt']])),
      cardsByIds: () => Promise.resolve(new Map()),
    } as unknown as PublicCatalogService,
    { find: () => Promise.resolve(undefined) } as unknown as CategoriesService,
    { findBySlug: () => Promise.resolve(null) } as unknown as ShopsService,
    {} as unknown as VisualSearchService,
    {
      activeUserIds: vi
        .fn()
        .mockResolvedValueOnce(new Set(opts.active?.[0] ?? []))
        .mockResolvedValueOnce(new Set(opts.active?.[1] ?? [])),
    } as unknown as UsersService,
    { record: vi.fn() } as unknown as AuditService,
  );
  return { service, rows };
}

describe('ClosetService', () => {
  it('records a delivered purchase once, with its slot', async () => {
    const { service, rows } = make({ lines: [{ orderItemId: 'oi1', productId: 'p1' }] });
    const first = await service.list('u1');
    await service.list('u1');
    expect(rows).toHaveLength(1);
    expect(first.items[0]).toMatchObject({ source: 'PURCHASE', slot: 'TOP' });
    expect(first.ownedSlots).toEqual(['TOP']);
  });

  it('refuses a link that is not a platform product page, without any request', async () => {
    const { service } = make({});
    await expect(service.addLink('u1', 'https://example.com/shirt')).rejects.toMatchObject({
      code: 'CLOSET_LINK_INVALID',
    });
    await expect(
      service.addLink('u1', 'https://stylist.ir/s/holiday/p/cmissing0000000'),
    ).rejects.toMatchObject({ code: 'CLOSET_LINK_INVALID' });
  });

  it('is closed while the operator has switched it off', async () => {
    const { service } = make({ enabled: false });
    await expect(service.list('u1')).rejects.toMatchObject({ code: 'CLOSET_DISABLED' });
  });

  it('the metric compares the next-month return of closet users with the others', async () => {
    const { service, rows } = make({});
    rows.push({
      id: 'x',
      userId: 'a',
      source: 'LINK',
      categoryId: 'top.shirt',
      slot: 'TOP',
      colorName: 'سفید',
      title: 't',
      shopSlug: null,
      productId: null,
      orderItemId: null,
      createdAt: new Date('2027-01-05T00:00:00Z'),
    });
    const service2 = make({
      active: [
        ['a', 'b', 'c'],
        ['a', 'b'],
      ],
    });
    service2.rows.push(...rows);
    const m = await service2.service.metric('2027-01');
    expect(m).toMatchObject({ closetUsers: 1, closetReturned: 1, otherUsers: 2, otherReturned: 1 });
    expect(m.ratio).toBe(2);
    expect(m.verdict).toBe('TOO_FEW');
    await expect(service.metric('1405-10-01')).rejects.toBeInstanceOf(DomainError);
  });
});
