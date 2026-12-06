// M1.8: EnrichmentService pieces that need no database — the Jalali month of the cap (Q169),
// canonical meta values (rejections compare equal after jsonb), the automatic trigger never
// throwing, and the proposal filter (vocabulary, rejected values, no number from AI).
import { describe, expect, it, vi } from 'vitest';
import { DomainError } from '../../src/common/domain-error';
import {
  EnrichmentService,
  jalaliMonthStart,
  metaValue,
} from '../../src/modules/catalog/enrichment.service';
import type { FinishedJob } from '../../src/modules/jobs';

describe('jalaliMonthStart', () => {
  it('is midnight Tehran on day 1 of the current Jalali month', () => {
    // 16 Azar 1405 → 1 Azar 1405 = 2026-11-22, 00:00 Tehran = 20:30 UTC the day before.
    expect(jalaliMonthStart(new Date('2026-12-07T12:00:00Z')).toISOString()).toBe(
      '2026-11-21T20:30:00.000Z',
    );
    // Just after midnight Tehran on day 1 is already the new month.
    expect(jalaliMonthStart(new Date('2026-11-21T20:31:00Z')).toISOString()).toBe(
      '2026-11-21T20:30:00.000Z',
    );
    // 1 Farvardin 1405 = 2026-03-21.
    expect(jalaliMonthStart(new Date('2026-04-02T08:00:00Z')).toISOString()).toBe(
      '2026-03-20T20:30:00.000Z',
    );
  });
});

describe('metaValue', () => {
  it('sorts object keys, so a value read back from jsonb compares equal', () => {
    expect(metaValue([{ name: 'نخ', pct: null }])).toBe(metaValue([{ pct: null, name: 'نخ' }]));
    expect(metaValue('SLIM')).toBe('"SLIM"');
    expect(metaValue(null)).toBeNull();
    expect(metaValue(['x'.repeat(500)])?.length).toBe(200);
  });
});

function service(over: Record<string, unknown> = {}) {
  const proposed: { key: string; value: unknown; confidence: number }[] = [];
  const tx = {
    product: { findUnique: vi.fn().mockResolvedValue({ status: 'DRAFT' }) },
  };
  const jobs = {
    inputOf: vi.fn().mockResolvedValue({
      productId: 'p1',
      refs: [{ mediaId: 'm1', role: 'GARMENT' }],
      title: 'پیراهن',
      description: null,
      categoryId: 'top.shirt',
      categories: [{ id: 'top.shirt', name: 'پیراهن' }],
    }),
  };
  const media = {
    listForProducts: vi.fn().mockResolvedValue([{ id: 'm1', status: 'APPROVED' }]),
  };
  const prisma = { forShop: vi.fn((_s: string, fn: (t: unknown) => unknown) => fn(tx)) };
  const provenance = {
    proposeAttribute: vi.fn(
      (
        _tx: unknown,
        _s: string,
        _p: string,
        key: string,
        value: unknown,
        _src: string,
        c: number,
      ) => {
        proposed.push({ key, value, confidence: c });
        return Promise.resolve(true);
      },
    ),
  };
  const feedback = { attributeDecisions: vi.fn().mockResolvedValue([]), record: vi.fn() };
  const deps = { prisma, jobs, media, provenance, feedback, ...over };
  const svc = new EnrichmentService(
    deps.prisma as never,
    deps.jobs as never,
    {} as never,
    deps.media as never,
    {} as never,
    deps.provenance as never,
    deps.feedback as never,
    {} as never,
  );
  return { svc, proposed, feedback, media };
}

const finished = (qc: unknown): FinishedJob => ({
  id: 'j1',
  shopId: 's1',
  type: 'ENRICH_ATTRIBUTES',
  status: 'SUCCEEDED',
  outputs: [],
  qc,
});

describe('EnrichmentService.propose', () => {
  it('proposes vocabulary values only, never a number, never a rejected value', async () => {
    const { svc, proposed, feedback } = service();
    feedback.attributeDecisions.mockResolvedValue([
      { key: 'pattern', outcome: 'REJECTED', value: '"STRIPED"', jobId: 'j0' },
    ]);
    const n = await svc.propose(
      finished({
        enrichment: {
          category: { value: 'top.shirt', confidence: 0.9 },
          attributes: {
            fit: { value: 'SLIM', confidence: 0.8 },
            pattern: { value: 'STRIPED', confidence: 0.9 },
            stretch: { value: 2, confidence: 0.9 },
            chest_flat: { value: 52, confidence: 1 },
            material: { value: [{ name: 'نخ', pct: 90 }], confidence: 0.5 },
          },
          title: null,
          description: null,
        },
      }),
    );
    expect(n).toBe(2);
    expect(proposed).toEqual([
      { key: 'fit', value: 'SLIM', confidence: 0.8 },
      { key: 'material', value: [{ name: 'نخ', pct: null }], confidence: 0.5 },
    ]);
  });

  it('drops a stale result: the main images changed while the job ran', async () => {
    const { svc, proposed, media } = service();
    media.listForProducts.mockResolvedValue([
      { id: 'm2', status: 'APPROVED' },
      { id: 'm1', status: 'APPROVED' },
    ]);
    const n = await svc.propose(
      finished({
        enrichment: {
          category: null,
          attributes: { fit: { value: 'SLIM', confidence: 0.8 } },
          title: null,
          description: null,
        },
      }),
    );
    expect(n).toBe(0);
    expect(proposed).toEqual([]);
  });

  it('ignores a job without an enrichment result', async () => {
    const { svc, proposed } = service();
    expect(await svc.propose(finished({ checks: [] }))).toBe(0);
    expect(proposed).toEqual([]);
  });
});

describe('EnrichmentService.trigger', () => {
  it('never throws: a failed schedule is logged and returns null', async () => {
    const { svc } = service();
    vi.spyOn(svc, 'schedule').mockRejectedValue(new DomainError('ENRICH_CAP_REACHED'));
    await expect(svc.trigger('s1', 'p1', 'image')).resolves.toBeNull();
  });
});
