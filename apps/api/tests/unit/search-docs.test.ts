// M2.1: a product in a category added after the category cache was filled is still public.
import { DEFAULT_HEALTH_WEIGHTS } from '@stylist/contracts';
import { describe, expect, it } from 'vitest';
import type { TenantTx } from '../../src/infra/prisma.service';
import type { CatalogSettingsService } from '../../src/modules/catalog/catalog-settings.service';
import type { CategoriesService } from '../../src/modules/catalog/categories.service';
import { SearchDocsService } from '../../src/modules/catalog/search-docs.service';
import type { ProductMediaService } from '../../src/modules/media';

const NEW_CATEGORY = {
  id: 'outer.manteau',
  nameFa: 'مانتو',
  parentId: null,
  isLeaf: true,
  garmentKind: 'OUTERWEAR',
  measurementKeys: [],
};

describe('SearchDocsService', () => {
  it('re-reads the categories once when a product names one the cache does not know', async () => {
    const calls: boolean[] = [];
    const categories = {
      all: (fresh = false) => {
        calls.push(fresh);
        return Promise.resolve(fresh ? [NEW_CATEGORY] : []);
      },
    } as unknown as CategoriesService;
    const settings = {
      healthWeights: () => Promise.resolve(DEFAULT_HEALTH_WEIGHTS),
    } as unknown as CatalogSettingsService;
    const media = {
      listForProducts: () =>
        Promise.resolve([
          {
            id: 'm1',
            productId: 'p1',
            status: 'PUBLISHED',
            colorName: null,
            aiGenerated: false,
            width: 600,
            height: 800,
            phash: null,
          },
        ]),
      publicUrls: () => ({ w400: 'https://x/w400.webp', w1200: 'https://x/w1200.webp' }),
      embeddings: () => Promise.resolve(new Map([['m1', { model: 'm', vector: [0.6, 0.8] }]])),
    } as unknown as ProductMediaService;
    const now = new Date('2026-12-07T00:00:00Z');
    const tx = {
      product: {
        findMany: () =>
          Promise.resolve([
            {
              id: 'p1',
              shopId: 's1',
              title: 'مانتو',
              description: null,
              categoryId: 'outer.manteau',
              gender: 'FEMALE',
              ageGroup: 'ADULT',
              createdAt: now,
              updatedAt: now,
              variants: [
                {
                  colorName: 'مشکی',
                  size: 'M',
                  priceRial: 9_000_000n,
                  isAvailable: true,
                  stock: null,
                },
              ],
              attributes: [],
              measurements: [],
            },
          ]),
      },
    } as unknown as TenantTx;
    const docs = await new SearchDocsService(categories, settings, media).documents(tx, 's1', [
      'p1',
    ]);
    expect(docs.get('p1')?.categoryPath).toEqual(['outer.manteau']);
    expect(calls).toEqual([false, true]);
    expect(docs.get('p1')?.imageVector).toEqual({ model: 'm', vector: [0.6, 0.8] });
  });
});
