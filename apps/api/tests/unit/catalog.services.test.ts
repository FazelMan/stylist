import type { CategoryView } from '@stylist/contracts';
import { describe, expect, it } from 'vitest';
import type { PrismaService, TenantTx } from '../../src/infra/prisma.service';
import { SettingsService } from '../../src/infra/settings.service';
import { CatalogSettingsService } from '../../src/modules/catalog/catalog-settings.service';
import { CategoriesService } from '../../src/modules/catalog/categories.service';
import { CsvImportService } from '../../src/modules/catalog/csv-import.service';
import { ProductsService } from '../../src/modules/catalog/products.service';
import { ProvenanceService } from '../../src/modules/catalog/provenance.service';
import { CreditsService } from '../../src/modules/credits/credits.service';
import { JobsService } from '../../src/modules/jobs/jobs.service';
import { MemoryPrivateStorage } from '../../src/modules/media/private-storage';
import { ProductMediaService } from '../../src/modules/media/product-media.service';
import { MemoryPublicStorage } from '../../src/modules/media/storage';
import { testEnv } from '../helpers/env';

/** JobsService for MEDIA_PROCESS paths, which use only the caller's transaction. */
const bareJobsService = () =>
  new JobsService(
    null as unknown as PrismaService,
    null as unknown as SettingsService,
    new CreditsService(null as unknown as PrismaService, null as never),
    testEnv(),
  );

type Row = Record<string, unknown> & { id: string };
type Where = Record<string, unknown>;

/** `where` matching for the few shapes the catalog services use: equality, `{ in }`, `{ not }`. */
function matches(row: Row, where: Where = {}): boolean {
  return Object.entries(where).every(([k, cond]) => {
    if (k === 'id_shopId') {
      const c = cond as { id: string; shopId: string };
      return row.id === c.id && row.shopId === c.shopId;
    }
    if (cond !== null && typeof cond === 'object' && !(cond instanceof Date)) {
      const c = cond as { in?: unknown[]; not?: unknown };
      if (c.in) return c.in.includes(row[k]);
      if ('not' in c) return row[k] !== c.not;
    }
    return row[k] === cond;
  });
}

/** In-memory table with the Prisma delegate methods the catalog services call. */
function table(rows: Row[] = []) {
  let seq = rows.length;
  const pick = (r: Row, select?: Record<string, boolean>) =>
    select ? Object.fromEntries(Object.keys(select).map((k) => [k, r[k]])) : { ...r };
  return {
    rows,
    findMany: ({ where, select }: { where?: Where; select?: Record<string, boolean> } = {}) =>
      Promise.resolve(rows.filter((r) => matches(r, where)).map((r) => pick(r, select))),
    findFirst: ({ where }: { where?: Where }) =>
      Promise.resolve(rows.find((r) => matches(r, where)) ?? null),
    findUnique: ({ where, select }: { where: Where; select?: Record<string, boolean> }) => {
      const r = rows.find((x) => matches(x, where));
      return Promise.resolve(r ? pick(r, select) : null);
    },
    count: ({ where }: { where?: Where }) =>
      Promise.resolve(rows.filter((r) => matches(r, where)).length),
    create: ({
      data,
      select,
    }: {
      data: Record<string, unknown>;
      select?: Record<string, boolean>;
    }) => {
      const r = { id: `r${String(++seq)}`, ...data } as Row;
      rows.push(r);
      return Promise.resolve(pick(r, select));
    },
    createMany: ({ data }: { data: Record<string, unknown>[] }) => {
      for (const d of data) rows.push({ id: `r${String(++seq)}`, ...d });
      return Promise.resolve({ count: data.length });
    },
    update: ({
      where,
      data,
      select,
    }: {
      where: Where;
      data: Record<string, unknown>;
      select?: Record<string, boolean>;
    }) => {
      const r = rows.find((x) => matches(x, where));
      if (!r) throw new Error('not found');
      Object.assign(r, data);
      return Promise.resolve(pick(r, select));
    },
    updateMany: ({ where, data }: { where: Where; data: Record<string, unknown> }) => {
      const hit = rows.filter((r) => matches(r, where));
      for (const r of hit) Object.assign(r, data);
      return Promise.resolve({ count: hit.length });
    },
    delete: ({ where }: { where: Where }) => {
      const i = rows.findIndex((x) => matches(x, where));
      if (i >= 0) rows.splice(i, 1);
      return Promise.resolve();
    },
    deleteMany: ({ where }: { where: Where }) => {
      for (let i = rows.length - 1; i >= 0; i--) {
        const r = rows[i];
        if (r && matches(r, where)) rows.splice(i, 1);
      }
      return Promise.resolve();
    },
  };
}

function fakeTx() {
  return {
    garmentMeasurement: table(),
    productAttribute: table(),
    product: table(),
    variant: table(),
    media: table(),
    job: table(),
  };
}
const asTx = (tx: ReturnType<typeof fakeTx>) => tx as unknown as TenantTx;

describe('ProvenanceService', () => {
  const provenance = new ProvenanceService();
  const keys = ['length', 'chest_flat'];
  const cells = (tx: ReturnType<typeof fakeTx>) =>
    tx.garmentMeasurement.rows.map(
      (r) => `${String(r.size)}/${String(r.key)}=${String(r.valueCm)}:${String(r.source)}`,
    );

  it('replaces the merchant table: unchanged values keep MERCHANT_MEASURED, changes take the new source', async () => {
    const tx = fakeTx();
    await provenance.replaceMerchantMeasurements(
      asTx(tx),
      's1',
      'p1',
      keys,
      [
        { size: 'M', key: 'length', valueCm: 70 },
        { size: 'M', key: 'chest_flat', valueCm: 50 },
      ],
      'MERCHANT_MEASURED',
    );
    await provenance.replaceMerchantMeasurements(
      asTx(tx),
      's1',
      'p1',
      keys,
      [
        { size: 'M', key: 'length', valueCm: 70 },
        { size: 'M', key: 'chest_flat', valueCm: 51 },
      ],
      'MERCHANT_DECLARED',
    );
    expect(cells(tx).sort()).toEqual([
      'M/chest_flat=51:MERCHANT_DECLARED',
      'M/length=70:MERCHANT_MEASURED',
    ]);
    expect(tx.garmentMeasurement.rows.every((r) => r.confidence === 1 && r.shopId === 's1')).toBe(
      true,
    );
  });

  it('clears left-out cells of the given keys but keeps keys hidden by a category change', async () => {
    const tx = fakeTx();
    await provenance.replaceMerchantMeasurements(
      asTx(tx),
      's1',
      'p1',
      ['length', 'inseam'],
      [
        { size: 'M', key: 'length', valueCm: 70 },
        { size: 'M', key: 'inseam', valueCm: 75 },
      ],
      'MERCHANT_DECLARED',
    );
    await provenance.replaceMerchantMeasurements(
      asTx(tx),
      's1',
      'p1',
      keys,
      [],
      'MERCHANT_DECLARED',
    );
    expect(cells(tx)).toEqual(['M/inseam=75:MERCHANT_DECLARED']);
  });

  it('never lets a size chart or AI value replace a merchant value', async () => {
    const tx = fakeTx();
    await provenance.replaceMerchantMeasurements(
      asTx(tx),
      's1',
      'p1',
      keys,
      [{ size: 'M', key: 'length', valueCm: 70 }],
      'MERCHANT_DECLARED',
    );
    const cell = { size: 'M', key: 'length', valueCm: 99 };
    expect(await provenance.proposeMeasurement(asTx(tx), 's1', 'p1', cell, 'SIZE_CHART', 0.9)).toBe(
      false,
    );
    expect(
      await provenance.proposeMeasurement(asTx(tx), 's1', 'p1', cell, 'AI_EXTRACTED', 0.99),
    ).toBe(false);
    expect(cells(tx)).toEqual(['M/length=70:MERCHANT_DECLARED']);
  });

  it('writes a proposal into an empty cell and lets a higher source replace a lower one', async () => {
    const tx = fakeTx();
    const cell = { size: 'L', key: 'length', valueCm: 72 };
    expect(
      await provenance.proposeMeasurement(asTx(tx), 's1', 'p1', cell, 'AI_EXTRACTED', 0.6),
    ).toBe(true);
    expect(
      await provenance.proposeMeasurement(
        asTx(tx),
        's1',
        'p1',
        { ...cell, valueCm: 73 },
        'SIZE_CHART',
        0.9,
      ),
    ).toBe(true);
    expect(
      await provenance.proposeMeasurement(
        asTx(tx),
        's1',
        'p1',
        { ...cell, valueCm: 74 },
        'AI_EXTRACTED',
        0.9,
      ),
    ).toBe(false);
    expect(cells(tx)).toEqual(['L/length=73:SIZE_CHART']);
    await expect(
      provenance.proposeMeasurement(asTx(tx), 's1', 'p1', cell, 'MERCHANT_DECLARED', 1),
    ).rejects.toThrow(/merchant path/);
  });

  it('creates measurements of a new product in one batch and refuses a product that has some', async () => {
    const tx = fakeTx();
    const values = [
      { size: 'S', key: 'length', valueCm: 68 },
      { size: 'M', key: 'length', valueCm: 70 },
    ];
    await provenance.createMerchantMeasurements(asTx(tx), 's1', 'p1', values, 'MERCHANT_DECLARED');
    expect(cells(tx)).toEqual(['S/length=68:MERCHANT_DECLARED', 'M/length=70:MERCHANT_DECLARED']);
    await expect(
      provenance.createMerchantMeasurements(asTx(tx), 's1', 'p1', values, 'MERCHANT_DECLARED'),
    ).rejects.toThrow(/new products/);
  });

  it('merchant attributes are MERCHANT_DECLARED and verified; null removes; AI never replaces them', async () => {
    const tx = fakeTx();
    await provenance.setMerchantAttributes(asTx(tx), 's1', 'p1', {
      fit: 'REGULAR',
      pattern: 'SOLID',
    });
    const fit = tx.productAttribute.rows.find((r) => r.key === 'fit');
    expect(fit).toMatchObject({ value: 'REGULAR', source: 'MERCHANT_DECLARED', confidence: 1 });
    expect(fit?.verifiedAt).toBeInstanceOf(Date);

    expect(
      await provenance.proposeAttribute(asTx(tx), 's1', 'p1', 'fit', 'SLIM', 'AI_EXTRACTED', 0.99),
    ).toBe(false);
    expect(
      await provenance.proposeAttribute(asTx(tx), 's1', 'p1', 'neckline', 'V', 'AI_EXTRACTED', 0.7),
    ).toBe(true);
    expect(tx.productAttribute.rows.find((r) => r.key === 'neckline')).toMatchObject({
      source: 'AI_EXTRACTED',
      verifiedAt: null,
    });

    await provenance.setMerchantAttributes(asTx(tx), 's1', 'p1', {
      pattern: null,
      neckline: 'ROUND',
    });
    expect(
      tx.productAttribute.rows.map((r) => `${String(r.key)}:${String(r.source)}`).sort(),
    ).toEqual(['fit:MERCHANT_DECLARED', 'neckline:MERCHANT_DECLARED']);
  });
});

describe('JobsService', () => {
  const jobs = bareJobsService();

  it('queues MEDIA_PROCESS at zero cost in the shop', async () => {
    const tx = fakeTx();
    const id = await jobs.enqueueMediaProcess(
      asTx(tx),
      's1',
      '00000000-0000-4000-8000-000000000001',
      'u1',
    );
    expect(tx.job.rows).toEqual([
      expect.objectContaining({
        id,
        shopId: 's1',
        type: 'MEDIA_PROCESS',
        costCredits: 0,
        createdByUserId: 'u1',
        input: { mediaId: '00000000-0000-4000-8000-000000000001' },
      }),
    ]);
  });

  it('rejects a malformed job input before writing', async () => {
    const tx = fakeTx();
    await expect(jobs.enqueueMediaProcess(asTx(tx), 's1', 'not-a-uuid', 'u1')).rejects.toThrow();
    expect(tx.job.rows).toHaveLength(0);
  });

  it('returns error codes of the given jobs only', async () => {
    const tx = fakeTx();
    tx.job.rows.push(
      { id: 'j1', shopId: 's1', errorCode: 'IMAGE_CORRUPT' },
      { id: 'j2', shopId: 's1', errorCode: null },
    );
    const codes = await jobs.errorCodes(asTx(tx), 's1', ['j1', 'j2']);
    expect([...codes]).toEqual([['j1', 'IMAGE_CORRUPT']]);
    expect((await jobs.errorCodes(asTx(tx), 's1', [])).size).toBe(0);
  });
});

describe('ProductMediaService', () => {
  const make = (ttl = '120') => {
    const storage = new MemoryPrivateStorage();
    const publicStorage = new MemoryPublicStorage();
    const service = new ProductMediaService(
      testEnv({ SIGNED_URL_TTL_SECONDS: ttl, PUBLIC_MEDIA_BASE_URL: 'https://cdn.example.ir/pm/' }),
      storage,
      publicStorage,
      bareJobsService(),
      null as unknown as PrismaService,
    );
    return { storage, publicStorage, service };
  };

  it('creates PENDING rows at the next position under a random shop-private key', async () => {
    const { service } = make();
    const tx = fakeTx();
    const a = await service.createPending(asTx(tx), 's1', { productId: 'p1', bytes: 1000 });
    const b = await service.createPending(asTx(tx), 's1', { productId: 'p1', bytes: 2000 });
    expect(a).toMatchObject({ status: 'PENDING', position: 0, bytes: 1000 });
    expect(b.position).toBe(1);
    expect(a.storageKey).toBe(`shops/s1/media/${a.id}/upload`);
    expect(a.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('signs the upload for SIGNED_URL_TTL_SECONDS and reports that expiry', async () => {
    const { service } = make('120');
    const tx = fakeTx();
    const row = await service.createPending(asTx(tx), 's1', { productId: null, bytes: 1000 });
    const before = Date.now();
    const signed = await service.presignUpload(row, 'image/jpeg');
    const ms = signed.expiresAt.getTime() - before;
    expect(ms).toBeGreaterThan(119_000);
    expect(ms).toBeLessThanOrEqual(121_000);
    expect(signed.headers['content-type']).toBe('image/jpeg');
  });

  it('views: signed URLs only for processed images, error code for rejected ones', async () => {
    const { service } = make();
    const tx = fakeTx();
    tx.job.rows.push({ id: 'j1', shopId: 's1', errorCode: 'IMAGE_TOO_SMALL' });
    const base = {
      shopId: 's1',
      productId: 'p1',
      colorName: null,
      position: 0,
      width: 0,
      height: 0,
    };
    const views = await service.views(asTx(tx), 's1', [
      { ...base, id: 'm1', status: 'APPROVED', jobId: 'j0' },
      { ...base, id: 'm2', status: 'REJECTED', jobId: 'j1' },
      { ...base, id: 'm3', status: 'PENDING', jobId: 'j3' },
    ] as never);
    expect(views[0]?.urls?.w400).toContain('shops/s1/media/m1/w400.webp');
    expect(views[1]).toMatchObject({ urls: null, errorCode: 'IMAGE_TOO_SMALL' });
    expect(views[2]).toMatchObject({ urls: null, processing: true, errorCode: null });
  });

  it('deletes every stored file of an item, its published copy included', async () => {
    const { storage, publicStorage, service } = make();
    storage.objects.set('shops/s1/media/m1/original.jpg', Buffer.from('x'));
    storage.objects.set('shops/s1/media/m1/w400.webp', Buffer.from('x'));
    storage.objects.set('shops/s1/media/m2/w400.webp', Buffer.from('x'));
    await publicStorage.put('shops/s1/p/m1/w400.webp', Buffer.from('x'), 'image/webp');
    await publicStorage.put('shops/s1/p/m2/w400.webp', Buffer.from('x'), 'image/webp');
    await service.deleteFiles('s1', 'm1');
    expect([...storage.objects.keys()]).toEqual(['shops/s1/media/m2/w400.webp']);
    expect([...publicStorage.objects.keys()]).toEqual(['shops/s1/p/m2/w400.webp']);
  });

  describe('publication (Decision Q73)', () => {
    const row = (id: string, status: string, kind = 'ORIGINAL') => ({
      id,
      shopId: 's1',
      productId: 'p1',
      kind,
      status,
      storageKey: `shops/s1/media/${id}/original.jpg`,
      colorName: null,
      position: 0,
      width: 1200,
      height: 1600,
      bytes: 1,
      jobId: null,
      aiGenerated: false,
    });
    const setup = () => {
      const ctx = make();
      const tx = fakeTx();
      tx.media.rows.push(row('m1', 'APPROVED'), row('m2', 'PENDING'), row('m3', 'REJECTED'));
      for (const id of ['m1', 'm2']) {
        ctx.storage.objects.set(`shops/s1/media/${id}/original.jpg`, Buffer.from('orig'));
        ctx.storage.objects.set(`shops/s1/media/${id}/w400.webp`, Buffer.from(`${id}-400`));
        ctx.storage.objects.set(`shops/s1/media/${id}/w1200.webp`, Buffer.from(`${id}-1200`));
      }
      return { ...ctx, tx };
    };

    it('publish copies only the WebP versions of approved images and marks them PUBLISHED', async () => {
      const { service, publicStorage, tx } = setup();
      await service.publish(asTx(tx), 's1', tx.media.rows as never);
      expect([...publicStorage.objects.keys()].sort()).toEqual([
        'shops/s1/p/m1/w1200.webp',
        'shops/s1/p/m1/w400.webp',
      ]);
      expect(publicStorage.objects.get('shops/s1/p/m1/w400.webp')).toMatchObject({
        contentType: 'image/webp',
        body: Buffer.from('m1-400'),
      });
      expect(tx.media.rows.map((r) => r.status)).toEqual(['PUBLISHED', 'PENDING', 'REJECTED']);
    });

    it('publish fails loudly (and writes no row) when a version is missing', async () => {
      const { service, storage, tx } = setup();
      storage.objects.delete('shops/s1/media/m1/w1200.webp');
      await expect(service.publish(asTx(tx), 's1', tx.media.rows as never)).rejects.toThrow(
        /w1200/,
      );
      expect(tx.media.rows[0]?.status).toBe('APPROVED');
    });

    it('unpublish returns the ids to clean up after commit and leaves files until then', async () => {
      const { service, publicStorage, tx } = setup();
      await service.publish(asTx(tx), 's1', tx.media.rows as never);
      const ids = await service.unpublish(asTx(tx), 's1', tx.media.rows as never);
      expect(ids).toEqual(['m1']);
      expect(tx.media.rows[0]?.status).toBe('APPROVED');
      expect(publicStorage.objects.size).toBe(2);
      await service.deletePublicFiles('s1', ids);
      expect(publicStorage.objects.size).toBe(0);
    });

    it('a rolled-back publication deletes the public files it wrote (no orphans)', async () => {
      const { service, publicStorage, tx } = setup();
      await expect(
        service.withPublishRollback('s1', async (onWritten) => {
          await service.publish(asTx(tx), 's1', tx.media.rows as never, onWritten);
          expect(publicStorage.objects.size).toBe(2);
          throw new Error('transaction failed');
        }),
      ).rejects.toThrow('transaction failed');
      expect(publicStorage.objects.size).toBe(0);
      // A committed one keeps them. (The fake tx does not roll back; restore the row as the DB would.)
      if (tx.media.rows[0]) tx.media.rows[0].status = 'APPROVED';
      await service.withPublishRollback('s1', (onWritten) =>
        service.publish(asTx(tx), 's1', tx.media.rows as never, onWritten),
      );
      expect(publicStorage.objects.size).toBe(2);
    });

    it('social URLs are null for an image without crops (processed before M1.4)', async () => {
      const { service, storage, tx } = setup();
      const m1 = tx.media.rows[0] as never;
      await expect(service.socialUrls(m1)).resolves.toBeNull();
      storage.objects.set('shops/s1/media/m1/square.jpg', Buffer.from('sq'));
      await expect(service.socialUrls(m1)).resolves.toBeNull();
      storage.objects.set('shops/s1/media/m1/story.jpg', Buffer.from('st'));
      await expect(service.socialUrls(m1)).resolves.toMatchObject({
        square: expect.stringContaining('square.jpg') as unknown,
        story: expect.stringContaining('story.jpg') as unknown,
      });
    });

    it('public URLs live on PUBLIC_MEDIA_BASE_URL, never a signed URL', () => {
      const { service } = make();
      expect(service.publicUrls({ shopId: 's1', id: 'm1' })).toEqual({
        w400: 'https://cdn.example.ir/pm/shops/s1/p/m1/w400.webp',
        w1200: 'https://cdn.example.ir/pm/shops/s1/p/m1/w1200.webp',
      });
    });
  });
});

const categories: CategoryView[] = [
  {
    id: 'bottom',
    nameFa: 'پایین‌تنه',
    parentId: null,
    garmentKind: 'BOTTOM',
    consumerTryOnAllowed: true,
    measurementKeys: [],
    isLeaf: false,
  },
  {
    id: 'bottom.jeans',
    nameFa: 'شلوار جین',
    parentId: 'bottom',
    garmentKind: 'BOTTOM',
    consumerTryOnAllowed: true,
    measurementKeys: ['waist_flat', 'inseam'],
    isLeaf: true,
  },
];

/** PrismaService whose forShop runs `fn` on the fake tx, or fails for the products in `failFor`. */
function fakePrisma(tx: ReturnType<typeof fakeTx>, failFor: string[] = []) {
  const scoped: string[] = [];
  const prisma = {
    forShop: async <T>(shopId: string, fn: (t: TenantTx) => Promise<T>) => {
      scoped.push(shopId);
      const before = tx.product.rows.length;
      const result = await fn(asTx(tx));
      const created = tx.product.rows.at(-1);
      if (tx.product.rows.length > before && failFor.includes(String(created?.title))) {
        tx.product.rows.pop();
        throw new Error('db failure');
      }
      return result;
    },
  } as unknown as PrismaService;
  return { prisma, scoped };
}

describe('CsvImportService', () => {
  const make = (tx: ReturnType<typeof fakeTx>, failFor: string[] = []) => {
    const { prisma, scoped } = fakePrisma(tx, failFor);
    const cats = { all: () => Promise.resolve(categories) } as unknown as CategoriesService;
    const settings = {
      measurementRanges: () => Promise.resolve({ waist_flat: { min: 15, max: 80 } }),
    } as unknown as CatalogSettingsService;
    return {
      service: new CsvImportService(prisma, cats, settings, new ProvenanceService(), {
        marketOf: () => Promise.resolve('IR'),
      } as never),
      scoped,
    };
  };
  const csv = (...rows: string[]) =>
    Buffer.from(
      ['title,category,gender,color,size,price_toman,m_waist_flat', ...rows].join('\n'),
      'utf8',
    );

  it('creates each product with its variants (rial) and merchant measurements, in the shop', async () => {
    const tx = fakeTx();
    const { service, scoped } = make(tx);
    const result = await service.import(
      's1',
      csv(
        'جین راسته,bottom.jeans,FEMALE,آبی,38,۹۵۰۰۰۰,۳۶',
        'جین راسته,bottom.jeans,FEMALE,آبی,40,950000,38',
      ),
    );
    expect(result).toMatchObject({ productsCreated: 1, productsRejected: 0, rowsImported: 2 });
    expect(scoped).toEqual(['s1']);
    expect(tx.variant.rows.map((v) => v.priceRial)).toEqual([9_500_000n, 9_500_000n]);
    expect(tx.garmentMeasurement.rows).toEqual([
      expect.objectContaining({
        size: '38',
        key: 'waist_flat',
        valueCm: 36,
        source: 'MERCHANT_DECLARED',
      }),
      expect.objectContaining({
        size: '40',
        key: 'waist_flat',
        valueCm: 38,
        source: 'MERCHANT_DECLARED',
      }),
    ]);
  });

  it('rejects only the failing product and reports its rows in Persian', async () => {
    const tx = fakeTx();
    const { service } = make(tx, ['خراب']);
    const result = await service.import(
      's1',
      csv(
        'سالم,bottom.jeans,FEMALE,آبی,38,950000,',
        'خراب,bottom.jeans,FEMALE,آبی,38,950000,',
        'بد,no.such,FEMALE,آبی,38,950000,',
      ),
    );
    expect(result).toMatchObject({ productsCreated: 1, productsRejected: 2, rowsImported: 1 });
    expect(result.errors.map((e) => `${String(e.row)}:${e.code}`)).toEqual([
      '3:CSV_PRODUCT_REJECTED',
      '4:CSV_CATEGORY_UNKNOWN',
    ]);
    expect(result.errors.every((e) => /[؀-ۿ]/.test(e.message))).toBe(true);
  });

  it('refuses files over the size limit and invalid UTF-8', async () => {
    const { service } = make(fakeTx());
    await expect(service.import('s1', Buffer.alloc(5 * 1024 * 1024 + 1))).rejects.toMatchObject({
      code: 'CSV_TOO_LARGE',
    });
    await expect(service.import('s1', Buffer.from([0xff, 0xfe, 0xfd]))).rejects.toMatchObject({
      code: 'CSV_INVALID',
    });
  });
});

describe('ProductsService', () => {
  const make = (mediaRows: Row[] = []) => {
    const media = {
      listForProducts: () => Promise.resolve(mediaRows),
    } as unknown as ProductMediaService;
    return new ProductsService(
      {} as unknown as PrismaService,
      {} as unknown as CategoriesService,
      {} as unknown as CatalogSettingsService,
      new ProvenanceService(),
      media,
      {} as never,
      { track: () => Promise.resolve(), trackClient: () => Promise.resolve(0) } as never,
    );
  };

  it('finds a product only within its shop', async () => {
    const tx = fakeTx();
    tx.product.rows.push({ id: 'p1', shopId: 's1', status: 'DRAFT', categoryId: 'bottom.jeans' });
    const products = make();
    await expect(products.mustFind(asTx(tx), 's1', 'p1')).resolves.toMatchObject({ id: 'p1' });
    await expect(products.mustFind(asTx(tx), 's2', 'p1')).rejects.toMatchObject({
      code: 'PRODUCT_NOT_FOUND',
    });
  });

  it('is ready for ACTIVE only with an available variant and an approved image', async () => {
    const tx = fakeTx();
    const noImage = make();
    tx.variant.rows.push({ id: 'v1', shopId: 's1', productId: 'p1', isAvailable: true });
    await expect(noImage.assertReady(asTx(tx), 's1', 'p1')).rejects.toMatchObject({
      code: 'PRODUCT_NOT_READY',
    });
    const withImage = make([{ id: 'm1', status: 'APPROVED' }]);
    await expect(withImage.assertReady(asTx(tx), 's1', 'p1')).resolves.toBeUndefined();
    const pending = make([{ id: 'm1', status: 'PENDING' }]);
    await expect(pending.assertReady(asTx(tx), 's1', 'p1')).rejects.toMatchObject({
      code: 'PRODUCT_NOT_READY',
    });
    const variant = tx.variant.rows[0];
    if (variant) variant.isAvailable = false;
    await expect(withImage.assertReady(asTx(tx), 's1', 'p1')).rejects.toMatchObject({
      code: 'PRODUCT_NOT_READY',
    });
  });
});

describe('SettingsService and catalog settings', () => {
  const make = (value: unknown) => {
    let reads = 0;
    const prisma = {
      client: {
        setting: {
          findUnique: () => {
            reads++;
            return Promise.resolve(value === undefined ? null : { value });
          },
        },
      },
    } as unknown as PrismaService;
    return { settings: new SettingsService(prisma), reads: () => reads };
  };

  it('reads a setting once per minute and falls back when it is missing or invalid', async () => {
    const ok = make({ length: { min: 10, max: 200 } });
    const catalog = new CatalogSettingsService(ok.settings);
    expect(await catalog.measurementRanges()).toEqual({ length: { min: 10, max: 200 } });
    await catalog.measurementRanges();
    expect(ok.reads()).toBe(1);

    const bad = new CatalogSettingsService(make({ length: { min: 'x' } }).settings);
    expect((await bad.measurementRanges()).length).toEqual({ min: 20, max: 180 });
    const missing = new CatalogSettingsService(make(undefined).settings);
    expect((await missing.healthWeights()).title).toBeGreaterThan(0);
  });
});

describe('CategoriesService', () => {
  it('marks leaves and refuses an unknown category', async () => {
    const prisma = {
      client: {
        category: {
          findMany: () => Promise.resolve(categories.map((c) => ({ ...c, isLeaf: undefined }))),
        },
      },
    } as unknown as PrismaService;
    const service = new CategoriesService(prisma);
    expect((await service.all()).map((c) => `${c.id}:${String(c.isLeaf)}`)).toEqual([
      'bottom:false',
      'bottom.jeans:true',
    ]);
    await expect(service.get('no.such')).rejects.toMatchObject({ code: 'CATEGORY_NOT_FOUND' });
  });
});
