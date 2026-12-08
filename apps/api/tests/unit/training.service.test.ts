// M4.1 (ADR 0036): the training manifest and the job rule behind it.
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../src/infra/prisma.service';
import type { AuditService } from '../../src/modules/audit';
import type { FeedbackService } from '../../src/modules/feedback';
import { trainingEligibleJob } from '../../src/modules/jobs';
import type { ProductMediaService, TrainingMedia } from '../../src/modules/media';
import type { ShopsService } from '../../src/modules/shops';
import { TrainingService } from '../../src/modules/training';

const row = (
  id: string,
  kind: TrainingMedia['kind'],
  jobId: string | null = null,
): TrainingMedia => ({
  id,
  shopId: 's1',
  productId: 'p1',
  kind,
  storageKey: `shops/s1/media/${id}.webp`,
  sha256: id.padEnd(64, '0'),
  width: 900,
  height: 1200,
  shotType: null,
  jobId,
});

function make(candidates: TrainingMedia[], retained: string[]) {
  const record = vi.fn();
  const service = new TrainingService(
    { forShop: (_id: string, fn: (tx: unknown) => unknown) => fn({}) } as unknown as PrismaService,
    { trainingConsentedIds: () => Promise.resolve(['s1']) } as unknown as ShopsService,
    { trainingCandidates: () => Promise.resolve(candidates) } as unknown as ProductMediaService,
    { retainConsented: () => Promise.resolve(new Set(retained)) } as unknown as FeedbackService,
    { record } as unknown as AuditService,
  );
  return { service, record };
}

describe('TrainingService', () => {
  it('keeps photos and only the generated outputs whose feedback keeps them', async () => {
    const { service } = make(
      [row('a', 'ORIGINAL'), row('b', 'GENERATED', 'j1'), row('c', 'GENERATED', 'j2')],
      ['j1'],
    );
    const built = await service.build();
    expect(built.items.map((i) => [i.mediaId, i.source])).toEqual([
      ['a', 'MERCHANT_PHOTO'],
      ['b', 'APPROVED_GENERATED'],
    ]);
    expect(built.jsonl.trim().split('\n')).toHaveLength(2);
    expect(built.manifestSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(built.shops).toBe(1);
  });

  it('the same data gives the same manifest hash; an export is audited with it', async () => {
    const { service, record } = make([row('a', 'ORIGINAL')], []);
    const one = await service.build();
    const exp = await service.export('u1', 'LoRA v1');
    expect(exp.manifestSha256).toBe(one.manifestSha256);
    const call = record.mock.calls[0]?.[0] as
      | { action: string; targetId: string; meta: { items: number; manifestSha256: string } }
      | undefined;
    expect(call?.action).toBe('TRAINING_DATA_EXPORTED');
    expect(call?.targetId).toBe(exp.exportId);
    expect(call?.meta).toMatchObject({ items: 1, manifestSha256: exp.manifestSha256 });
  });

  it('an empty export is an empty file', async () => {
    const { service } = make([], []);
    expect((await service.build()).jsonl).toBe('');
  });
});

describe('trainingEligibleJob', () => {
  const refs = (...roles: string[]) => ({ refs: roles.map((role) => ({ mediaId: 'm', role })) });
  it('takes seller studio and photoshoot outputs on garments only', () => {
    expect(trainingEligibleJob('STUDIO_DRESS', refs('GARMENT', 'DETAIL'))).toBe(true);
    expect(trainingEligibleJob('PHOTOSHOOT_SHOT', refs('GARMENT'))).toBe(true);
  });
  it('never a person or persona reference, a shopper job, or an unreadable input', () => {
    expect(trainingEligibleJob('STUDIO_DRESS', refs('PERSONA', 'GARMENT'))).toBe(false);
    expect(trainingEligibleJob('STUDIO_DRESS', refs('PERSON', 'GARMENT'))).toBe(false);
    expect(trainingEligibleJob('CONSUMER_TRYON', refs('GARMENT'))).toBe(false);
    expect(trainingEligibleJob('SHOPPER_PHOTO_CHECK', refs('GARMENT'))).toBe(false);
    expect(trainingEligibleJob('STUDIO_DRESS', 'not an object')).toBe(false);
  });
});
