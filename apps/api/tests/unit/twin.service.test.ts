// M4.3 (ADR 0038): twin service rules with fakes — Enterprise only, size limit, a real GLB only,
// a valid sidecar only; nothing is stored when a check fails.
import { TWIN_MAX_BYTES } from '@stylist/contracts';
import { describe, expect, it, vi } from 'vitest';
import { DomainError } from '../../src/common/domain-error';
import type { PrismaService } from '../../src/infra/prisma.service';
import type { AuditService } from '../../src/modules/audit';
import {
  type CatalogSettingsService,
  type CategoriesService,
  type ProvenanceService,
  TwinService,
} from '../../src/modules/catalog';
import type { ProductMediaService } from '../../src/modules/media';
import type { ShopsService } from '../../src/modules/shops';
import { garmentGlb } from '../fixtures/glb';

function make(tier: 'NONE' | 'STANDARD' | 'PREMIUM', seller: string[] = []) {
  const putTwin = vi.fn(() => Promise.resolve('shops/s/twins/p/u1/abc.glb'));
  const deleteTwinFile = vi.fn(() => Promise.resolve());
  const proposed: { size: string; key: string; valueCm: number }[] = [];
  const record = vi.fn(() => Promise.resolve());
  const tx = {
    product: {
      findFirst: () => Promise.resolve({ categoryId: 'outer.manteau' }),
      update: () => Promise.resolve({}),
    },
    variant: { findMany: () => Promise.resolve([{ size: 'M' }, { size: 'L' }]) },
    garmentTwin: {
      findFirst: () => Promise.resolve({ storageKey: 'shops/s/twins/p/u0/old.glb' }),
      upsert: (q: { create: Record<string, unknown> }) =>
        Promise.resolve({ ...q.create, createdAt: new Date('2026-12-09T10:00:00Z') }),
    },
  };
  const forShop = vi.fn((_shopId: string, fn: (t: typeof tx) => unknown) => fn(tx));
  const service = new TwinService(
    { forShop } as unknown as PrismaService,
    { slaTierOf: () => Promise.resolve(tier) } as unknown as ShopsService,
    {
      putTwin,
      deleteTwinFile,
      twinUrl: () => Promise.resolve('https://minio.local/signed'),
    } as unknown as ProductMediaService,
    {
      proposeMeasurement: (
        _tx: unknown,
        _shop: string,
        _product: string,
        v: { size: string; key: string; valueCm: number },
      ) => {
        proposed.push(v);
        return Promise.resolve(!seller.includes(`${v.size}/${v.key}`));
      },
    } as unknown as ProvenanceService,
    {
      get: () => Promise.resolve({ measurementKeys: ['length', 'chest_flat', 'shoulder'] }),
    } as unknown as CategoriesService,
    {
      measurementRanges: () =>
        Promise.resolve({ length: { min: 20, max: 180 }, chest_flat: { min: 20, max: 90 } }),
    } as unknown as CatalogSettingsService,
    { record } as unknown as AuditService,
  );
  return { service, putTwin, deleteTwinFile, forShop, proposed, record };
}

const sidecar = JSON.stringify({ tool: 'STYLE3D', unit: 'cm', sizes: { M: { length: 76 } } });
const codeOf = async (p: Promise<unknown>) => {
  const err = await p.catch((e: unknown) => e);
  return err instanceof DomainError ? err.code : String(err);
};

describe('TwinService (M4.3)', () => {
  it('refuses a shop without an SLA before reading anything', async () => {
    const { service, putTwin, forShop } = make('NONE');
    expect(await codeOf(service.upload('s', 'u', 'p', garmentGlb(0.6, 0.75, 0.25), sidecar))).toBe(
      'TWIN_ENTERPRISE_ONLY',
    );
    expect(putTwin).not.toHaveBeenCalled();
    expect(forShop).not.toHaveBeenCalled();
  });

  it('checks size, file and sidecar before storing', async () => {
    const { service, putTwin } = make('PREMIUM');
    const big = Buffer.alloc(TWIN_MAX_BYTES + 1);
    expect(await codeOf(service.upload('s', 'u', 'p', big, sidecar))).toBe('TWIN_TOO_LARGE');
    expect(await codeOf(service.upload('s', 'u', 'p', undefined, sidecar))).toBe(
      'TWIN_FILE_INVALID',
    );
    expect(
      await codeOf(service.upload('s', 'u', 'p', Buffer.from('glTF but not really'), sidecar)),
    ).toBe('TWIN_FILE_INVALID');
    expect(await codeOf(service.upload('s', 'u', 'p', garmentGlb(0.6, 0.75, 0.25), '{'))).toBe(
      'TWIN_MEASUREMENTS_INVALID',
    );
    expect(putTwin).not.toHaveBeenCalled();
  });

  it('applies the usable values, keeps the seller ones, then removes the previous file', async () => {
    const { service, putTwin, deleteTwinFile, proposed, record } = make('STANDARD', ['M/length']);
    const view = await service.upload(
      's',
      'u',
      'p',
      garmentGlb(0.6, 1.05, 0.25),
      JSON.stringify({
        tool: 'CLO',
        unit: 'mm',
        sizes: { M: { length: 1050, chest_flat: 520 }, XL: { length: 1090 }, L: { inseam: 700 } },
      }),
    );
    expect(proposed).toEqual([
      { size: 'M', key: 'length', valueCm: 105 },
      { size: 'M', key: 'chest_flat', valueCm: 52 },
    ]);
    expect(view).toMatchObject({
      applied: 1,
      kept: 1,
      lengthMismatch: false,
      bboxCm: [60, 105, 25],
    });
    expect(view.rejected).toEqual([
      { size: 'XL', key: 'length', reason: 'SIZE_UNKNOWN' },
      { size: 'L', key: 'inseam', reason: 'KEY_NOT_IN_CATEGORY' },
    ]);
    expect(putTwin).toHaveBeenCalledTimes(1);
    expect(deleteTwinFile).toHaveBeenCalledWith('s', 'p', 'shops/s/twins/p/u0/old.glb');
    expect(record).toHaveBeenCalledTimes(1);
  });

  it('stores nothing when every value is unusable', async () => {
    const { service, putTwin } = make('PREMIUM');
    expect(
      await codeOf(
        service.upload(
          's',
          'u',
          'p',
          garmentGlb(0.6, 0.75, 0.25),
          JSON.stringify({ tool: 'CLO', unit: 'cm', sizes: { XL: { length: 80 } } }),
        ),
      ),
    ).toBe('TWIN_NO_VALID_MEASUREMENTS');
    expect(putTwin).not.toHaveBeenCalled();
  });

  it('parses the sidecar strictly', () => {
    expect(TwinService.parseMeasurements(sidecar).tool).toBe('STYLE3D');
    expect(() => TwinService.parseMeasurements(undefined)).toThrow(DomainError);
    expect(() =>
      TwinService.parseMeasurements(JSON.stringify({ tool: 'CLO', unit: 'cm', sizes: {}, x: 1 })),
    ).toThrow(DomainError);
  });
});
