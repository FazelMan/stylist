import { Inject, Injectable } from '@nestjs/common';
import { type TryonHistoryItem, aiJobInputSchema } from '@stylist/contracts';
import { ENV, type Env } from '../../config/env';
import { PrismaService } from '../../infra/prisma.service';
import { ProductsService } from '../catalog';
import { JobsService } from '../jobs';
import type { PrivateStorage } from '../media';
import { ShopsService } from '../shops';
import { SHOPPER_STORAGE } from './tryon-retention.service';

const HISTORY_LIMIT = 50;

/**
 * Try-on history of a buyer account (phase-2 M2.6, ADR 0025). A shopper session joins the account
 * only when the buyer presses «add this device's try-ons to my account»; «clear history» unlinks
 * every session. A result shows only while it exists (30-day retention, rule 7), only with a short
 * signed URL, and only once it was delivered (viewing history never captures credits).
 */
@Injectable()
export class TryonHistoryService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(SHOPPER_STORAGE) private readonly storage: PrivateStorage,
  ) {}

  private get db() {
    return this.prisma.unscoped('shopper sessions are not tenant data (one cookie, many shops)');
  }

  /** Links the cookie's session to the buyer; a session linked to someone else stays theirs. */
  async claim(userId: string, sessionId: string | null): Promise<{ linked: boolean }> {
    if (!sessionId) return { linked: false };
    const { count } = await this.db.shopperSession.updateMany({
      where: { id: sessionId, OR: [{ userId: null }, { userId }] },
      data: { userId },
    });
    return { linked: count === 1 };
  }

  async forget(userId: string): Promise<void> {
    await this.db.shopperSession.updateMany({ where: { userId }, data: { userId: null } });
  }

  async list(userId: string): Promise<{ items: TryonHistoryItem[]; linkedSessions: number }> {
    const sessions = await this.db.shopperSession.findMany({
      where: { userId },
      select: { id: true },
    });
    const jobs = await this.jobs.tryonsOfSessions(
      sessions.map((s) => s.id),
      HISTORY_LIMIT,
    );
    const metas = jobs.map((j) => aiJobInputSchema.safeParse(j.input).data?.tryon ?? null);
    const shopIds = [...new Set(jobs.map((j) => j.shopId))];
    const shops = new Map<string, { slug: string; name: string }>();
    const titles = new Map<string, string>();
    for (const shopId of shopIds) {
      const s = await this.shops.byId(shopId);
      shops.set(shopId, { slug: s.slug, name: s.name });
      const ids = jobs.flatMap((j, i) =>
        j.shopId === shopId && metas[i] ? [metas[i].productId] : [],
      );
      const t = await this.prisma.forShop(shopId, (tx) => this.products.titles(tx, shopId, ids));
      for (const [id, title] of t) titles.set(id, title);
    }
    const items: TryonHistoryItem[] = [];
    for (const [i, j] of jobs.entries()) {
      const meta = metas[i] ?? null;
      const key = j.outputKeys[0];
      const shown = j.status === 'SUCCEEDED' && j.deliveredAt !== null && key;
      items.push({
        jobId: j.id,
        shop: shops.get(j.shopId) ?? { slug: '', name: '' },
        productId: meta?.productId ?? null,
        productTitle: meta ? (titles.get(meta.productId) ?? null) : null,
        status: j.status,
        resultUrl: shown
          ? await this.storage.presignGet(key, this.env.SIGNED_URL_TTL_SECONDS)
          : null,
        createdAt: j.createdAt.toISOString(),
      });
    }
    return { items, linkedSessions: sessions.length };
  }
}
