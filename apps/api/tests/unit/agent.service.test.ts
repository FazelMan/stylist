// M4.4 (ADR 0039): shopping agent rules with fakes — at most five shops, a stale or unconfirmed
// total places nothing, one order per shop, the reservation is undone when placing fails, and the
// agent never asks for a payment itself.
import { describe, expect, it, vi } from 'vitest';
import { DomainError } from '../../src/common/domain-error';
import type { PrismaService } from '../../src/infra/prisma.service';
import type { SettingsService } from '../../src/infra/settings.service';
import { AgentService } from '../../src/modules/agent';
import type { AuditService } from '../../src/modules/audit';
import type { OrdersService } from '../../src/modules/storefront';

const line = (shopSlug: string, n = 1) => ({
  shopSlug,
  productId: `product${String(n)}xx`,
  variantId: `variant${String(n)}xx`,
  quantity: 1,
});
const address = {
  recipientName: 'سارا رضایی',
  phone: '+989121112233',
  province: 'تهران',
  city: 'تهران',
  address: 'خیابان آزادی، کوچه یکم، پلاک ۱۲',
  postalCode: '1234567890',
};

function make(opts: { expired?: boolean; confirmed?: string[]; createFails?: boolean } = {}) {
  const plan = {
    id: 'plan1',
    userId: 'u1',
    lines: [line('rose', 1), line('rose', 2), line('parsa', 3)],
    expiresAt: new Date(Date.now() + (opts.expired ? -1 : 1) * 60_000),
    createdAt: new Date(),
    orders: (opts.confirmed ?? []).map((shopSlug) => ({ shopSlug, orderId: `o-${shopSlug}` })),
  };
  const reservations = { create: vi.fn(), update: vi.fn(), delete: vi.fn() };
  reservations.create.mockResolvedValue({ id: 'r1' });
  const prisma = {
    client: {
      agentPlan: {
        findFirst: vi.fn((q: { where: { userId: string } }) =>
          Promise.resolve(q.where.userId === 'u1' ? plan : null),
        ),
        create: vi.fn((q: { data: Record<string, unknown> }) =>
          Promise.resolve({ ...plan, ...q.data, orders: [] }),
        ),
      },
      agentPlanOrder: reservations,
    },
  };
  const orders = {
    quote: vi.fn((slug: string) =>
      Promise.resolve({
        shop: { slug, name: slug },
        lines: [],
        totalRial: slug === 'rose' ? 45_400_000n : 21_000_000n,
        blocked: null,
      }),
    ),
    create: vi.fn(() =>
      opts.createFails
        ? Promise.reject(new DomainError('ORDER_ITEM_UNAVAILABLE'))
        : Promise.resolve({
            order: { id: 'o1', status: 'PENDING_PAYMENT' },
            payUrl: 'https://pay.test/fake/1',
          }),
    ),
    pay: vi.fn(),
    getMine: vi.fn(),
  };
  const service = new AgentService(
    prisma as unknown as PrismaService,
    { raw: () => Promise.resolve(undefined) } as unknown as SettingsService,
    orders as unknown as OrdersService,
    {} as unknown as AuditService,
  );
  return { service, orders, reservations };
}

const codeOf = async (p: Promise<unknown>) => {
  const err = await p.catch((e: unknown) => e);
  return err instanceof DomainError ? err.code : String(err);
};
const confirmRose = (s: AgentService, total = '45400000') =>
  s.confirm('u1', 'plan1', {
    ...address,
    shopSlug: 'rose',
    expectedTotalRial: total,
    confirm: true,
  });

describe('AgentService (M4.4)', () => {
  it('refuses more than five shops in one plan', async () => {
    const { service } = make();
    const lines = ['a1', 'b2', 'c3', 'd4', 'e5', 'f6'].map((s, i) => line(`shop-${s}`, i));
    expect(await codeOf(service.plan('u1', { lines, source: 'STYLIST' }))).toBe(
      'AGENT_TOO_MANY_SHOPS',
    );
  });

  it('places one shop order on its exact total, online, and never pays', async () => {
    const { service, orders } = make();
    const r = await confirmRose(service);
    expect(r.payUrl).toBe('https://pay.test/fake/1');
    expect(orders.create).toHaveBeenCalledTimes(1);
    expect(orders.create).toHaveBeenCalledWith(
      'u1',
      'rose',
      expect.objectContaining({ payment: 'ONLINE' }) as unknown,
      45_400_000n,
    );
    expect(orders.pay).not.toHaveBeenCalled();
  });

  it('a stale total, an expired plan, a confirmed shop or a stranger places nothing', async () => {
    const changed = make();
    expect(await codeOf(confirmRose(changed.service, '45000000'))).toBe('AGENT_TOTAL_CHANGED');
    expect(changed.orders.create).not.toHaveBeenCalled();
    const expired = make({ expired: true });
    expect(await codeOf(confirmRose(expired.service))).toBe('AGENT_PLAN_EXPIRED');
    const done = make({ confirmed: ['rose'] });
    expect(await codeOf(confirmRose(done.service))).toBe('AGENT_ALREADY_CONFIRMED');
    const { service, orders } = make();
    expect(
      await codeOf(
        service.confirm('u2', 'plan1', {
          ...address,
          shopSlug: 'rose',
          expectedTotalRial: '45400000',
          confirm: true,
        }),
      ),
    ).toBe('AGENT_PLAN_NOT_FOUND');
    expect(orders.create).not.toHaveBeenCalled();
  });

  it('undoes the reservation when the order cannot be placed', async () => {
    const { service, reservations } = make({ createFails: true });
    expect(await codeOf(confirmRose(service))).toBe('ORDER_ITEM_UNAVAILABLE');
    expect(reservations.delete).toHaveBeenCalledWith({ where: { id: 'r1' } });
  });
});
