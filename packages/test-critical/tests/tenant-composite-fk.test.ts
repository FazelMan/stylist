// Critical test — ADR 0013 / Decision Q18: a child row can never carry a shopId different from its
// tenant parent; the database itself rejects it (composite foreign keys [parentId, shopId]).
// Every composite relation is covered: a matching insert succeeds, a mismatched insert fails, and
// moving an existing child to another shop fails.
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from '@stylist/db';

let prisma: PrismaClient;

/** Tenant parents created once per shop. */
interface Parents {
  shopId: string;
  productId: string;
  variantId: string;
  mediaId: string;
  identityPackId: string;
  batchId: string;
  jobId: string;
  connectionId: string;
  userId: string;
  orderId: string;
}
let A: Parents;
let B: Parents;

async function rejects(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    await fn();
  } catch (err) {
    return err;
  }
  throw new Error('expected the database to reject the write, but it succeeded');
}

let seq = 0;
const uniq = () => `u${++seq}`;

async function createParents(slug: string): Promise<Parents> {
  const shopId = (await prisma.shop.create({ data: { slug, name: slug } })).id;
  const productId = (
    await prisma.product.create({
      data: { shopId, title: 'T', categoryId: 'top.tshirt', gender: 'UNISEX' },
    })
  ).id;
  const variantId = (
    await prisma.variant.create({
      data: { shopId, productId, colorName: 'مشکی', size: 'M', priceRial: 1n },
    })
  ).id;
  const mediaId = (
    await prisma.media.create({
      data: {
        shopId,
        productId,
        kind: 'ORIGINAL',
        storageKey: uniq(),
        width: 1,
        height: 1,
        bytes: 1,
        sha256: uniq(),
      },
    })
  ).id;
  const identityPackId = (
    await prisma.identityPack.create({
      data: {
        shopId,
        personaId: 'persona-public',
        name: 'P',
        kind: 'SYNTHETIC',
        refImageKeys: [],
        heightCm: 170,
      },
    })
  ).id;
  const batchId = (
    await prisma.photoshootBatch.create({ data: { shopId, identityPackId, createdBy: 'test' } })
  ).id;
  const jobId = (
    await prisma.job.create({
      data: { shopId, type: 'PHOTOSHOOT_SHOT', input: {}, costCredits: 0 },
    })
  ).id;
  const connectionId = (
    await prisma.wooConnection.create({
      data: {
        shopId,
        siteUrl: `https://${slug}.test`,
        consumerKeyEnc: 'x',
        consumerSecretEnc: 'x',
        webhookSecretEnc: 'x',
      },
    })
  ).id;
  const userId = (
    await prisma.user.create({ data: { phone: `+98912${String(++seq).padStart(7, '0')}` } })
  ).id;
  const orderId = (await newOrder(shopId, userId)).id;
  return {
    shopId,
    productId,
    variantId,
    mediaId,
    identityPackId,
    batchId,
    jobId,
    connectionId,
    userId,
    orderId,
  };
}

function newUser(): Promise<{ id: string }> {
  return prisma.user.create({
    data: { phone: `+98912${String(++seq).padStart(7, '0')}` },
    select: { id: true },
  });
}

/** An M2.6 storefront order of `shopId` (ADR 0025). */
function newOrder(shopId: string, userId: string): Promise<{ id: string }> {
  return prisma.order.create({
    data: {
      shopId,
      userId,
      code: uniq().toUpperCase().padEnd(8, 'X'),
      status: 'DELIVERED',
      paymentMethod: 'ARRANGE',
      itemsRial: 1n,
      totalRial: 1n,
      recipientName: 'R',
      phone: '+989120000000',
      province: 'P',
      city: 'C',
      address: 'address line',
      postalCode: '1234567890',
    },
    select: { id: true },
  });
}

/**
 * One composite relation: `create(parents, shopId)` builds a child of `parents` carrying `shopId`;
 * `move(id, shopId)` changes an existing child's shopId.
 */
interface Relation {
  name: string;
  create: (p: Parents, shopId: string) => Promise<{ id: string }>;
  move: (id: string, shopId: string) => Promise<unknown>;
}

const relations: Relation[] = [
  {
    // M4.3 (ADR 0038): one twin per product, so each check gets a fresh product of the parent shop.
    name: 'GarmentTwin → Product',
    create: async (p, shopId) => {
      const product = await prisma.product.create({
        data: { shopId: p.shopId, title: 'T', categoryId: 'top.tshirt', gender: 'UNISEX' },
      });
      return prisma.garmentTwin.create({
        data: {
          shopId,
          productId: product.id,
          tool: 'CLO',
          storageKey: `shops/${p.shopId}/twins/${product.id}/x.glb`,
          bytes: 1000,
          sha256: uniq(),
          bboxCm: [60, 75, 25],
          vertices: 8,
          applied: 0,
          kept: 0,
        },
      });
    },
    move: (id, shopId) => prisma.garmentTwin.update({ where: { id }, data: { shopId } }),
  },
  {
    name: 'Variant → Product',
    create: (p, shopId) =>
      prisma.variant.create({
        data: { shopId, productId: p.productId, colorName: uniq(), size: 'L', priceRial: 1n },
      }),
    move: (id, shopId) => prisma.variant.update({ where: { id }, data: { shopId } }),
  },
  {
    name: 'ProductAttribute → Product',
    create: (p, shopId) =>
      prisma.productAttribute.create({
        data: {
          shopId,
          productId: p.productId,
          key: uniq(),
          value: 'REGULAR',
          source: 'MERCHANT_DECLARED',
          confidence: 1,
        },
      }),
    move: (id, shopId) => prisma.productAttribute.update({ where: { id }, data: { shopId } }),
  },
  {
    name: 'GarmentMeasurement → Product',
    create: (p, shopId) =>
      prisma.garmentMeasurement.create({
        data: {
          shopId,
          productId: p.productId,
          size: 'M',
          key: uniq(),
          valueCm: '70.0',
          source: 'MERCHANT_MEASURED',
          confidence: 1,
        },
      }),
    move: (id, shopId) => prisma.garmentMeasurement.update({ where: { id }, data: { shopId } }),
  },
  {
    name: 'Media → Product',
    create: (p, shopId) =>
      prisma.media.create({
        data: {
          shopId,
          productId: p.productId,
          kind: 'ORIGINAL',
          storageKey: uniq(),
          width: 1,
          height: 1,
          bytes: 1,
          sha256: uniq(),
        },
      }),
    move: (id, shopId) => prisma.media.update({ where: { id }, data: { shopId } }),
  },
  {
    name: 'Media → Job',
    create: (p, shopId) =>
      prisma.media.create({
        data: {
          shopId,
          jobId: p.jobId,
          kind: 'GENERATED',
          storageKey: uniq(),
          width: 1,
          height: 1,
          bytes: 1,
          sha256: uniq(),
        },
      }),
    move: (id, shopId) => prisma.media.update({ where: { id }, data: { shopId } }),
  },
  {
    name: 'GarmentPhoto → Product and Media',
    create: (p, shopId) =>
      prisma.garmentPhoto.create({
        data: { shopId, productId: p.productId, mediaId: p.mediaId, role: 'FRONT' },
      }),
    move: (id, shopId) => prisma.garmentPhoto.update({ where: { id }, data: { shopId } }),
  },
  {
    name: 'PhotoshootBatch → IdentityPack',
    create: (p, shopId) =>
      prisma.photoshootBatch.create({
        data: { shopId, identityPackId: p.identityPackId, createdBy: 'test' },
      }),
    move: (id, shopId) => prisma.photoshootBatch.update({ where: { id }, data: { shopId } }),
  },
  {
    name: 'Job → PhotoshootBatch',
    create: (p, shopId) =>
      prisma.job.create({
        data: {
          shopId,
          photoshootBatchId: p.batchId,
          type: 'PHOTOSHOOT_SHOT',
          input: {},
          costCredits: 0,
        },
      }),
    move: (id, shopId) => prisma.job.update({ where: { id }, data: { shopId } }),
  },
  {
    name: 'GenerationTrace → Job (M1.5, Q84)',
    create: (p, shopId) =>
      prisma.generationTrace.create({
        data: {
          shopId,
          jobId: p.jobId,
          attempt: 1,
          adapter: 'fake:openrouter/openrouter_images',
          providerModel: 'm',
          routerConfigVersion: 'r',
          qcConfigVersion: 'q',
          workerVersion: 'w',
          inputHashes: [],
          structuredInput: {},
          qcResults: [],
          finalVerdict: 'PASS',
          queueMs: 0,
          runMs: 0,
        },
      }),
    move: (id, shopId) => prisma.generationTrace.update({ where: { id }, data: { shopId } }),
  },
  {
    name: 'Feedback → Job (M1.5, Q14)',
    create: (p, shopId) =>
      prisma.feedback.create({
        data: { shopId, jobId: p.jobId, actor: 'MERCHANT', target: 'STUDIO_RESULT', rating: 1 },
      }),
    move: (id, shopId) => prisma.feedback.update({ where: { id }, data: { shopId } }),
  },
  {
    name: 'OrderIntent → Product',
    create: (p, shopId) =>
      prisma.orderIntent.create({ data: { shopId, productId: p.productId, channel: 'WHATSAPP' } }),
    move: (id, shopId) => prisma.orderIntent.update({ where: { id }, data: { shopId } }),
  },
  {
    name: 'OrderIntent → Variant',
    create: (p, shopId) =>
      prisma.orderIntent.create({
        data: { shopId, productId: p.productId, variantId: p.variantId, channel: 'TELEGRAM' },
      }),
    move: (id, shopId) => prisma.orderIntent.update({ where: { id }, data: { shopId } }),
  },
  {
    name: 'OrderItem → Order',
    create: (p, shopId) =>
      prisma.orderItem.create({
        data: {
          shopId,
          orderId: p.orderId,
          productId: p.productId,
          variantId: p.variantId,
          title: 'T',
          colorName: 'مشکی',
          size: 'M',
          unitPriceRial: 1n,
          quantity: 1,
        },
      }),
    move: (id, shopId) => prisma.orderItem.update({ where: { id }, data: { shopId } }),
  },
  {
    name: 'WishlistItem → Product',
    // One row per user and product: each child gets a fresh buyer.
    create: async (p, shopId) =>
      prisma.wishlistItem.create({
        data: { shopId, userId: (await newUser()).id, productId: p.productId },
      }),
    move: (id, shopId) => prisma.wishlistItem.update({ where: { id }, data: { shopId } }),
  },
  {
    name: 'ShopRating → Order',
    // One rating per order: each child gets a fresh order of the parent shop.
    create: async (p, shopId) =>
      prisma.shopRating.create({
        data: {
          shopId,
          orderId: (await newOrder(p.shopId, p.userId)).id,
          userId: p.userId,
          stars: 5,
        },
      }),
    move: (id, shopId) => prisma.shopRating.update({ where: { id }, data: { shopId } }),
  },
  {
    name: 'SyncRun → WooConnection',
    create: (p, shopId) =>
      prisma.syncRun.create({
        data: { shopId, connectionId: p.connectionId, type: 'FULL', status: 'OK', counts: {} },
      }),
    move: (id, shopId) => prisma.syncRun.update({ where: { id }, data: { shopId } }),
  },
  {
    name: 'WebhookEvent → WooConnection',
    create: (p, shopId) =>
      prisma.webhookEvent.create({
        data: {
          shopId,
          connectionId: p.connectionId,
          deliveryId: uniq(),
          topic: 'product.updated',
          resourceId: '1',
          status: 'RECEIVED',
        },
      }),
    move: (id, shopId) => prisma.webhookEvent.update({ where: { id }, data: { shopId } }),
  },
];

beforeAll(async () => {
  prisma = createPrismaClient(inject('databaseUrl'));
  await prisma.category.create({
    data: {
      id: 'top.tshirt',
      nameFa: 'تیشرت',
      garmentKind: 'TOP',
      consumerTryOnAllowed: true,
      measurementKeys: ['length'],
    },
  });
  await prisma.modelPersona.create({
    data: {
      id: 'persona-public',
      shopId: null,
      name: 'P',
      imageKey: 'k',
      gender: 'FEMALE',
      source: 'SYNTHETIC',
    },
  });
  A = await createParents('shop-a');
  B = await createParents('shop-b');
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('ADR 0013 — composite tenant foreign keys', () => {
  describe.each(relations)('$name', (rel) => {
    it('accepts a child whose shopId matches its parent', async () => {
      const child = await rel.create(A, A.shopId);
      expect(child.id).toBeTruthy();
    });

    it('rejects inserting a child with another shop’s shopId', async () => {
      // Prisma maps SQLSTATE 23503 (foreign_key_violation) to P2003.
      expect(await rejects(() => rel.create(A, B.shopId))).toMatchObject({ code: 'P2003' });
    });

    it('rejects moving an existing child to another shop', async () => {
      const child = await rel.create(A, A.shopId);
      expect(await rejects(() => rel.move(child.id, B.shopId))).toMatchObject({ code: 'P2003' });
    });
  });
});
