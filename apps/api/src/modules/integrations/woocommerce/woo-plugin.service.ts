import { Inject, Injectable } from '@nestjs/common';
import {
  type BatchView,
  type PluginPhotoshootBody,
  type PluginStatus,
  type WidgetTarget,
  SHOT_TYPES,
  type pluginCategoriesSchema,
  type pluginCategoryMapBody,
  type pluginPublishBody,
  type pluginSuggestBody,
  type pluginSuggestionsSchema,
} from '@stylist/contracts';
import type { z } from 'zod';
import { fa } from '@stylist/i18n';
import { DomainError } from '../../../common/domain-error';
import { ENV, type Env } from '../../../config/env';
import { PrismaService } from '../../../infra/prisma.service';
import { CategoriesService, ExternalProductsService } from '../../catalog';
import { CreditsService } from '../../credits';
import { JobsService } from '../../jobs';
import { ExternalMediaService } from '../../media';
import { MembersService, ShopsService } from '../../shops';
import { GarmentSpecService, IdentityPackService, PhotoshootService } from '../../studio';
import { type WooConn, WooConnectionService } from './woo-connection.service';
import { suggestCategory } from './woo-suggest';

type Categories = z.infer<typeof pluginCategoriesSchema>;

/**
 * What the plugin can do inside wp-admin (M1.10), always as its own shop: status and balance,
 * category mapping, a photoshoot of a synced product and publishing it back. Actions with no
 * signed-in platform user are recorded as the shop's owner (Q193).
 */
@Injectable()
export class WooPluginService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WooConnectionService) private readonly connections: WooConnectionService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(MembersService) private readonly members: MembersService,
    @Inject(CreditsService) private readonly credits: CreditsService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
    @Inject(ExternalProductsService) private readonly products: ExternalProductsService,
    @Inject(ExternalMediaService) private readonly media: ExternalMediaService,
    @Inject(IdentityPackService) private readonly packs: IdentityPackService,
    @Inject(GarmentSpecService) private readonly specs: GarmentSpecService,
    @Inject(PhotoshootService) private readonly photoshoot: PhotoshootService,
  ) {}

  private async actor(shopId: string): Promise<string> {
    const [owner] = await this.members.ownerIds(shopId);
    if (!owner) throw new DomainError('SHOP_FORBIDDEN');
    return owner;
  }

  async status(conn: WooConn): Promise<PluginStatus> {
    const { shopId } = conn;
    const names = await this.shops.namesOf([shopId]);
    const shop = names.get(shopId) ?? { name: '', slug: '' };
    const view = await this.connections.view(shopId);
    const wallet = await this.credits.find({ shopId });
    const costs = await this.prisma.forShop(shopId, async (tx) => ({
      shot: await this.jobs.shopCost(tx, shopId, 'PHOTOSHOOT_SHOT'),
      pack: await this.jobs.shopCost(tx, shopId, 'IDENTITY_PACK_CREATE'),
    }));
    const packs = (await this.packs.list(shopId)).filter((p) => p.lockedAt !== null);
    const tryon = await this.shops.byId(shopId);
    return {
      shop: { id: shopId, name: shop.name, slug: shop.slug },
      connection: {
        status: view.status ?? 'DISCONNECTED',
        lastSyncAt: view.lastSyncAt,
        lastError: view.lastError,
        lastRun: view.lastRun,
      },
      balance: wallet ? Math.max(0, wallet.balance - wallet.reserved) : 0,
      costs,
      packs: packs.map((p) => ({ id: p.id, name: p.name })),
      shotTypes: [...SHOT_TYPES],
      panelUrl: `${this.env.PUBLIC_SITE_URL}/dashboard`,
      // M1.9 (Q206): the plugin shows the try-on button only for a live shop that offers it.
      tryonEnabled: tryon.tryOnEnabled && tryon.status === 'ACTIVE',
    };
  }

  /**
   * The try-on widget target (M1.9, Q206): connection id (the shop's public key in the page) and
   * a Woo product id → the storefront product, and the seller's site origin that may frame it.
   */
  async widgetTarget(connectionId: string, wooProductId: string): Promise<WidgetTarget> {
    const conn = await this.connections.forSignature(connectionId);
    if (!conn || !/^[0-9]{1,20}$/.test(wooProductId)) throw new DomainError('PRODUCT_NOT_FOUND');
    const shop = await this.shops.byId(conn.shopId);
    const product = await this.products.find(conn.shopId, wooProductId);
    if (shop.status !== 'ACTIVE' || !product || product.status !== 'ACTIVE') {
      throw new DomainError('PRODUCT_NOT_FOUND');
    }
    return { shopSlug: shop.slug, productId: product.id, siteOrigin: new URL(conn.siteUrl).origin };
  }

  /**
   * The widget script (Q206): loaded by the plugin's button after the click, opens the try-on page
   * of this platform in an iframe. No third-party code; the page origin is fixed here.
   */
  widgetScript(): string {
    const site = JSON.stringify(new URL(this.env.PUBLIC_SITE_URL).origin);
    const title = JSON.stringify(fa.tryon.title);
    return `(function(){if(window.faicTryon)return;var SITE=${site};
function close(){var o=document.getElementById('faic-tryon');if(o&&o.parentNode)o.parentNode.removeChild(o);}
window.addEventListener('message',function(e){if(e.origin===SITE&&e.data==='faic-tryon-close')close();});
window.faicTryon={open:function(btn){close();var c=btn.getAttribute('data-connection')||'',p=btn.getAttribute('data-product')||'';
if(!/^[a-z0-9]{10,40}$/.test(c)||!/^[0-9]{1,20}$/.test(p))return;
var o=document.createElement('div');o.id='faic-tryon';o.setAttribute('role','dialog');o.setAttribute('aria-modal','true');
o.setAttribute('style','position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center');
var f=document.createElement('iframe');f.src=SITE+'/tryon/embed/'+c+'/'+p;f.title=${title};
f.setAttribute('style','width:min(480px,100%);height:min(780px,100%);border:0;border-radius:12px;background:#fff');
o.appendChild(f);o.addEventListener('click',function(e){if(e.target===o)close();});
document.addEventListener('keydown',function k(e){if(e.key==='Escape'){close();document.removeEventListener('keydown',k);}});
document.body.appendChild(o);f.focus();}};})();
`;
  }

  async categoriesView(conn: WooConn): Promise<Categories> {
    const all = await this.categories.all();
    const maps = await this.prisma.forShop(conn.shopId, (tx) =>
      tx.wooCategoryMap.findMany({
        where: { shopId: conn.shopId, connectionId: conn.id },
        select: { wooCategoryId: true, categoryId: true },
        orderBy: { wooCategoryId: 'asc' },
      }),
    );
    return {
      categories: all.map((c) => ({
        id: c.id,
        nameFa: c.nameFa,
        isLeaf: c.isLeaf,
        measurementKeys: c.measurementKeys,
      })),
      maps,
      measurementLabels: Object.fromEntries(
        [...new Set(all.flatMap((c) => c.measurementKeys))].map((k) => [
          k,
          (fa.measurements.keys as Record<string, { label: string } | undefined>)[k]?.label ?? k,
        ]),
      ),
    };
  }

  async suggest(
    body: z.output<typeof pluginSuggestBody>,
  ): Promise<z.infer<typeof pluginSuggestionsSchema>> {
    const all = await this.categories.all();
    return {
      suggestions: body.categories.map((c) => ({
        wooCategoryId: c.id,
        categoryId: suggestCategory(c.name, all),
      })),
    };
  }

  /** Q198: the seller confirms each mapping; only exact (leaf) categories are accepted. */
  async putMaps(conn: WooConn, body: z.output<typeof pluginCategoryMapBody>): Promise<Categories> {
    const { shopId } = conn;
    for (const m of body.maps) {
      if (m.categoryId === null) continue;
      const c = await this.categories.find(m.categoryId);
      if (!c?.isLeaf) throw new DomainError('VALIDATION_FAILED', { fields: ['categoryId'] });
    }
    await this.prisma.forShop(shopId, async (tx) => {
      for (const m of body.maps) {
        if (m.categoryId === null) {
          await tx.wooCategoryMap.deleteMany({
            where: { shopId, connectionId: conn.id, wooCategoryId: m.wooCategoryId },
          });
          continue;
        }
        await tx.wooCategoryMap.upsert({
          where: {
            connectionId_wooCategoryId: { connectionId: conn.id, wooCategoryId: m.wooCategoryId },
            shopId,
          },
          create: {
            shopId,
            connectionId: conn.id,
            wooCategoryId: m.wooCategoryId,
            wooName: m.wooName,
            categoryId: m.categoryId,
          },
          update: { wooName: m.wooName, categoryId: m.categoryId },
        });
      }
    });
    return this.categoriesView(conn);
  }

  /**
   * A photoshoot of one synced product from its product page: the photos are the product's own
   * images that the sync already imported (attachment ids), the spec is saved on the product.
   */
  async photoshootCreate(
    conn: WooConn,
    body: PluginPhotoshootBody,
    idempotencyKey: string | undefined,
  ): Promise<{ batchId: string; reviewUrl: string }> {
    if (!idempotencyKey) throw new DomainError('IDEMPOTENCY_KEY_REQUIRED');
    const { shopId } = conn;
    const product = await this.products.find(shopId, body.productId);
    if (!product || product.status === 'ARCHIVED') throw new DomainError('WOO_PRODUCT_NOT_LINKED');
    const photos = await this.prisma.forShop(shopId, async (tx) => {
      const out = [];
      for (const p of body.photos) {
        const media = await this.media.importedPhoto(tx, shopId, product.id, p.attachmentId);
        if (!media || (media.status !== 'APPROVED' && media.status !== 'PUBLISHED')) {
          throw new DomainError('WOO_IMAGE_INVALID');
        }
        out.push({
          role: p.role,
          mediaId: media.id,
          colorName: p.colorName,
          colorTarget: p.colorTarget,
        });
      }
      return out;
    });
    await this.specs.putSpec(shopId, product.id, body.spec);
    for (const p of photos) await this.specs.addPhoto(shopId, product.id, p);
    const userId = await this.actor(shopId);
    const batch = await this.photoshoot.create(
      shopId,
      userId,
      {
        productIds: [product.id],
        shotTypes: body.shotTypes,
        identityPackId: body.identityPackId,
        colors: {},
      },
      `woo:${conn.id}:${idempotencyKey}`,
    );
    return {
      batchId: batch.id,
      reviewUrl: `${this.env.PUBLIC_SITE_URL}/dashboard/photoshoot/batches/${batch.id}`,
    };
  }

  batch(conn: WooConn, batchId: string): Promise<BatchView> {
    return this.photoshoot.view(conn.shopId, batchId);
  }

  async publish(
    conn: WooConn,
    batchId: string,
    body: z.output<typeof pluginPublishBody>,
  ): Promise<{ published: number; zipUrl: string | null }> {
    const { shopId } = conn;
    const userId = await this.actor(shopId);
    for (const a of body.approve)
      await this.photoshoot.approve(shopId, userId, a.jobId, a.mediaIds);
    return this.photoshoot.publish(shopId, userId, batchId, {
      target: 'WOOCOMMERCE',
      featuredShot: body.featuredShot,
    });
  }

  links(shopId: string) {
    return this.products.links(shopId);
  }
}
