// Critical test — docs/06 §4, M1.13 acceptance: no phone number, email or street address is ever
// stored in Feedback.comment, whichever path writes it (the NPS endpoint or FeedbackService).
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

let api: TestApi;
let db: PrismaClient;

const CONTACT = [
  'با ۰۹۱۲۳۴۵۶۷۸۹ تماس بگیرید',
  'شماره +98 912 345 6789 هست',
  'call 0912-345-6789 please',
  'ایمیل من ali.rezaei@example.com است',
  'آدرس: تهران، خیابان آزادی، کوچه ۱۲، پلاک ۴',
  'کد پستی ۱۲۳۴۵۶۷۸۹۰ را بنویسید',
  'me＠mail.ir',
];
const FORBIDDEN = [/[0-9۰-۹٠-٩]{7,}/, /[0-9۰-۹](?:[\s-]*[0-9۰-۹]){6,}/, /@|＠/, /خیابان|کوچه|پلاک/];

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
});
afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

describe('feedback comments never keep contact data (docs/06 §4)', () => {
  it('FeedbackService scrubs every comment before it is stored', async () => {
    const shop = await db.shop.create({ data: { slug: `pii-${Date.now()}`, name: 'pii' } });
    const ids: string[] = [];
    for (const comment of CONTACT) {
      ids.push(
        (
          await api.feedback.record({
            actor: 'SHOPPER',
            target: 'GENERAL',
            shopId: shop.id,
            comment,
          })
        ).id,
      );
      ids.push((await api.feedback.record({ actor: 'MERCHANT', target: 'GENERAL', comment })).id);
    }
    const rows = await db.feedback.findMany({ where: { id: { in: ids } } });
    expect(rows).toHaveLength(ids.length);
    for (const row of rows) {
      for (const pattern of FORBIDDEN) expect(row.comment ?? '').not.toMatch(pattern);
    }
  });

  it('the NPS endpoint stores the scrubbed comment', async () => {
    const owner = await api.login('+989120009811');
    const shop = await db.shop.create({ data: { slug: `pii-nps-${Date.now()}`, name: 'nps' } });
    await db.shopMember.create({ data: { shopId: shop.id, userId: owner.userId, role: 'OWNER' } });
    const res = await fetch(`${api.baseUrl}/v1/shops/${shop.id}/feedback/nps`, {
      method: 'POST',
      headers: { authorization: `Bearer ${owner.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ score: 7, comment: CONTACT.join(' ') }),
    });
    expect(res.status).toBe(200);
    const row = await db.feedback.findFirstOrThrow({ where: { shopId: shop.id } });
    for (const pattern of FORBIDDEN) expect(row.comment ?? '').not.toMatch(pattern);
  });

  it('analytics events keep no contact data or raw IP (docs/06 §4)', async () => {
    const shop = await db.shop.create({
      data: { slug: `pii-ev-${Date.now()}`, name: 'ev', status: 'ACTIVE' },
    });
    const res = await fetch(`${api.baseUrl}/v1/public/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9' },
      body: JSON.stringify({
        sessionId: 'sess_critical_000001',
        events: [
          { name: 'storefront.shop_view', shopSlug: shop.slug, props: {} },
          {
            name: 'storefront.product_view',
            shopSlug: shop.slug,
            props: { productId: 'p1', phone: '09123456789', email: 'a@b.c' },
          },
        ],
      }),
    });
    expect(res.status).toBe(204);
    const rows = await db.analyticsEvent.findMany({ where: { shopId: shop.id } });
    expect(rows.map((r) => r.name)).toEqual(['storefront.shop_view']);
    const raw = JSON.stringify(rows, (_k, v: unknown) => (typeof v === 'bigint' ? String(v) : v));
    expect(raw).not.toMatch(/09123456789|@|203\.0\.113\.9|127\.0\.0\.1/);
  });
});
