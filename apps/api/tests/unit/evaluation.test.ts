// M1.13 pure parts: PII scrubbing (Q165), the Jalali month of NPS (Q157), the alert rules of
// docs/06 §9 (Q160) and FeedbackService input checks.
import { ANALYTICS_EVENTS, CLIENT_EVENT_NAMES } from '@stylist/contracts';
import { describe, expect, it } from 'vitest';
import {
  type AlertMetrics,
  alertThresholdsSchema,
  evaluateAlerts,
} from '../../src/modules/admin/alerts';
import { FeedbackService, PII_MARKERS, jalaliMonth, scrubPii } from '../../src/modules/feedback';
import type { PrismaService } from '../../src/infra/prisma.service';
import { MemoryRedis } from '../helpers/memory-redis';

describe('scrubPii (Q165)', () => {
  it.each([
    ['با ۰۹۱۲ ۳۴۵ ۶۷۸۹ تماس بگیرید', PII_MARKERS.phone],
    ['شماره +98-912-345-6789', PII_MARKERS.phone],
    ['٠٩١٢٣٤٥٦٧٨٩', PII_MARKERS.phone],
    ['(021) 8888 7777', PII_MARKERS.phone],
    ['a.b+c@mail.co.ir', PII_MARKERS.email],
    ['me ＠ mail . com', PII_MARKERS.email],
    ['تهران خیابان آزادی کوچه ۵ پلاک ۱۲. ممنون', PII_MARKERS.address],
    ['کد پستی ۱۲۳۴۵۶۷۸۹۰', PII_MARKERS.address],
  ])('removes contact data from %s', (input, marker) => {
    const out = scrubPii(input) ?? '';
    expect(out).toContain(marker);
    expect(out).not.toMatch(/[0-9۰-۹٠-٩]{7,}|@|＠|خیابان|پلاک/);
  });

  it('keeps ordinary text, short numbers and the sentence after an address', () => {
    expect(scrubPii('سایز ۳۸ کمی تنگ بود')).toBe('سایز 38 کمی تنگ بود');
    expect(scrubPii('خیابان شلوغ بود. رنگ عالی')).toBe(`${PII_MARKERS.address}. رنگ عالی`);
  });

  it('drops empty input and caps the length at 500', () => {
    expect(scrubPii(undefined)).toBeNull();
    expect(scrubPii('   ')).toBeNull();
    expect(scrubPii('ا'.repeat(600))).toHaveLength(500);
  });
});

describe('jalaliMonth (Q157)', () => {
  it('changes on the first of a Jalali month in Tehran, not on the Gregorian one', () => {
    // 1 Dey 1405 = 22 December 2026; Tehran is UTC+03:30.
    expect(jalaliMonth(new Date('2026-12-21T20:29:00Z'))).toBe('1405-9');
    expect(jalaliMonth(new Date('2026-12-21T20:31:00Z'))).toBe('1405-10');
    expect(jalaliMonth(new Date('2026-12-01T12:00:00Z'))).toBe('1405-9');
  });
});

const T = alertThresholdsSchema.parse({});
const quiet: AlertMetrics = {
  adapters: [],
  reasons: [],
  costPerApproved: { recent: null, base: null },
  tryonRating: { mean: null, count: 0 },
  queue: { queued: 0, oldestMinutes: 0 },
  wooSync: { total: 0, failed: 0 },
};

describe('evaluateAlerts (docs/06 §9)', () => {
  it('stays quiet on normal numbers', () => {
    expect(
      evaluateAlerts(
        {
          adapters: [
            { adapter: 'a', recentTotal: 50, recentPass: 45, baseTotal: 300, basePass: 280 },
          ],
          reasons: [{ reason: 'FACE_CHANGED', recent: 6, base: 35 }],
          costPerApproved: { recent: 0.05, base: 0.045 },
          tryonRating: { mean: 3.1, count: 40 },
          queue: { queued: 12, oldestMinutes: 2 },
          wooSync: { total: 200, failed: 20 },
        },
        T,
      ),
    ).toEqual([]);
  });

  it('acceptance drop over 10 points with enough volume', () => {
    const drop = { adapter: 'a', recentTotal: 25, recentPass: 15, baseTotal: 100, basePass: 90 };
    expect(evaluateAlerts({ ...quiet, adapters: [drop] }, T).map((a) => a.rule)).toEqual([
      'ACCEPTANCE_DROP',
    ]);
    // Same drop on 10 attempts: too little volume.
    const few = { ...drop, recentTotal: 10, recentPass: 6 };
    expect(evaluateAlerts({ ...quiet, adapters: [few] }, T)).toEqual([]);
    // Exactly 10 points: not more than 10.
    const edge = { adapter: 'a', recentTotal: 100, recentPass: 80, baseTotal: 100, basePass: 90 };
    expect(evaluateAlerts({ ...quiet, adapters: [edge] }, T)).toEqual([]);
  });

  it('reason spike above twice the daily mean, fallback and feedback reasons together', () => {
    const fired = evaluateAlerts(
      {
        ...quiet,
        reasons: [
          { reason: 'FACE_CHANGED', recent: 4, base: 14 },
          { reason: 'FACE_CHANGED', recent: 3, base: 0 },
        ],
      },
      T,
    );
    expect(fired).toEqual([expect.objectContaining({ rule: 'REASON_SPIKE', key: 'FACE_CHANGED' })]);
    expect(fired[0]?.values.recent).toBe('۷');
  });

  it('cost rise over 20%, low try-on rating, queue backlog', () => {
    const rules = evaluateAlerts(
      {
        ...quiet,
        costPerApproved: { recent: 0.13, base: 0.1 },
        tryonRating: { mean: 2.2, count: 12 },
        queue: { queued: 5, oldestMinutes: 11 },
      },
      T,
    ).map((a) => a.rule);
    expect(rules).toEqual(['COST_RISE', 'TRYON_RATING_LOW', 'QUEUE_BACKLOG']);
    expect(evaluateAlerts({ ...quiet, tryonRating: { mean: 1.5, count: 3 } }, T)).toEqual([]);
  });
});

describe('FeedbackService.record input checks', () => {
  const service = new FeedbackService({} as unknown as PrismaService, new MemoryRedis());

  it.each([
    [{ reasons: ['NOT_A_CODE'] }],
    [{ target: 'TRYON_RESULT' as const, rating: 5 }],
    [{ target: 'NPS' as const, rating: -1 }],
    [{ rating: 2.5 }],
  ])('rejects %o', async (extra) => {
    await expect(
      service.record({ actor: 'MERCHANT', target: 'GENERAL', ...extra }),
    ).rejects.toMatchObject({ code: 'FEEDBACK_INVALID' });
  });
});

describe('analytics allow-list (docs/06 §6)', () => {
  it('client events are a subset; props hold no free contact fields', () => {
    for (const name of CLIENT_EVENT_NAMES) expect(ANALYTICS_EVENTS[name]).toBeDefined();
    expect(
      ANALYTICS_EVENTS['storefront.product_view'].safeParse({ productId: 'p', phone: '1' }).success,
    ).toBe(false);
    expect(
      ANALYTICS_EVENTS['order_intent.clicked'].safeParse({ productId: null, channel: 'TELEGRAM' })
        .success,
    ).toBe(true);
  });

  it('WooCommerce sync failures above 10% with enough volume (M1.10)', () => {
    const fired = evaluateAlerts({ ...quiet, wooSync: { total: 40, failed: 5 } }, T);
    expect(fired).toEqual([expect.objectContaining({ rule: 'WOO_SYNC_FAILURES', key: 'all' })]);
    expect(fired[0]?.values.total).toBe('۴۰');
    // Exactly 10%, or too few: quiet.
    expect(evaluateAlerts({ ...quiet, wooSync: { total: 40, failed: 4 } }, T)).toEqual([]);
    expect(evaluateAlerts({ ...quiet, wooSync: { total: 5, failed: 5 } }, T)).toEqual([]);
  });
});
