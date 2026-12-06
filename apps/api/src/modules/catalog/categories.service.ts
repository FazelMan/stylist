import { Inject, Injectable } from '@nestjs/common';
import type { CategoryView } from '@stylist/contracts';
import { DomainError } from '../../common/domain-error';
import { PrismaService } from '../../infra/prisma.service';

const TTL_MS = 60_000;

/** The Taxonomy (docs/02 §2, seeded per Q40). Not tenant data; cached briefly. */
@Injectable()
export class CategoriesService {
  private cache: { at: number; list: CategoryView[] } | null = null;

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async all(fresh = false): Promise<CategoryView[]> {
    if (!fresh && this.cache && Date.now() - this.cache.at < TTL_MS) return this.cache.list;
    const rows = await this.prisma.client.category.findMany({ orderBy: { id: 'asc' } });
    const parents = new Set(rows.flatMap((r) => (r.parentId ? [r.parentId] : [])));
    const list = rows.map((r) => ({
      id: r.id,
      nameFa: r.nameFa,
      parentId: r.parentId,
      garmentKind: r.garmentKind,
      consumerTryOnAllowed: r.consumerTryOnAllowed,
      measurementKeys: r.measurementKeys,
      isLeaf: !parents.has(r.id),
    }));
    this.cache = { at: Date.now(), list };
    return list;
  }

  /** A miss re-reads the table once: a category added since the cache was filled is found. */
  async find(id: string): Promise<CategoryView | undefined> {
    const cached = (await this.all()).find((c) => c.id === id);
    return cached ?? (await this.all(true)).find((c) => c.id === id);
  }

  async get(id: string): Promise<CategoryView> {
    const c = await this.find(id);
    if (!c) throw new DomainError('CATEGORY_NOT_FOUND', { fields: ['categoryId'] });
    return c;
  }
}
