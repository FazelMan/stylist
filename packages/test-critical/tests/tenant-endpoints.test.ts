// Critical test — docs/05 §2.3 and docs/04 (Tenant): a member of shop A has no path to shop B's
// data through any seller endpoint. The endpoint list is read from the running API's own routes,
// so a new route is covered (or fails the guard check) without editing this file.
import { type RouteInfo, type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * Routes that are deliberately not scoped to one shop. Anything else must be a seller route
 * (`:shopId` + @ShopRole); adding a route here is a reviewed decision.
 */
const NOT_SHOP_SCOPED = new Set([
  'GET /v1/health',
  'POST /v1/auth/otp/request',
  'POST /v1/auth/otp/verify',
  'POST /v1/auth/password/login',
  'POST /v1/auth/password/set',
  'POST /v1/auth/refresh',
  'POST /v1/auth/logout',
  'GET /v1/me',
  // ADR 0081: ends the calling token's own impersonation session; no shop data.
  'POST /v1/auth/impersonation/end',
  'GET /v1/dev/sms-outbox',
  'POST /v1/shops',
  'GET /v1/shops/mine',
  'GET /v1/shops/slug-availability',
  // Decision Q70: the Taxonomy is public, not shop data.
  'GET /v1/categories',
  // M1.4 public storefront: no login, a shop is chosen by its public slug and only its ACTIVE
  // products are returned. Isolation between shops is checked by storefront-isolation.test.ts.
  'GET /v1/public/shops/:slug',
  'GET /v1/public/shops/:slug/products',
  'GET /v1/public/shops/:slug/products/:productId',
  'GET /v1/public/shops/:slug/sitemap',
  'POST /v1/public/order-intents',
  // M1.11 (Q146): a public abuse report names a shop by its public slug; it only writes a report
  // row (read by the console) and returns its id, never shop data.
  'POST /v1/reports',
  // M1.13 (docs/06 §6, ADR 0017): browser analytics of a public storefront, by its public slug.
  // Writes allow-listed events only (ids and codes), returns nothing, rate limited per IP.
  'POST /v1/public/events',
  // M1.9 shopper try-on: no login; a shop by its public slug, and the signed tryon_sid cookie is
  // the only key to a session's own photos and jobs (another session gets 404). Checked by
  // tryon-isolation.test.ts.
  'GET /v1/public/tryon/availability/:shopSlug/:productId',
  'GET /v1/public/tryon/personas',
  'GET /v1/public/personas/:file',
  'GET /v1/public/ai-status',
  // ADR 0050: counting redirect to a radar item's page (no tenant data); ADR 0052: the radar
  // items a logged search showed (ids and positions only).
  'GET /v1/public/go/:id',
  'POST /v1/public/radar/seen',
  'GET /v1/public/radar/items/:id',
  'GET /v1/public/widget/tryon.js',
  'GET /v1/public/widget/tryon/:connectionId/:wooProductId',
  'POST /v1/public/tryon/session',
  'POST /v1/public/tryon/photos/upload-url',
  'POST /v1/public/tryon/photos/:photoId/check',
  'DELETE /v1/public/tryon/photos/:photoId',
  'POST /v1/public/tryon/jobs',
  'GET /v1/public/tryon/jobs/:jobId',
  'POST /v1/public/tryon/jobs/:jobId/feedback',
  // M1.9 task 8: «سایز مناسب بود؟» by the random token of the order text; writes one feedback.
  'POST /v1/public/order-fit/:token',
  // M1.5 (Decision Q87): a job is addressed by its id; the API resolves the job's shop and
  // answers 404 JOB_NOT_FOUND to anyone who is not a member of it. Checked below.
  'GET /v1/jobs/:jobId',
  'GET /v1/jobs/:jobId/events',
  'POST /v1/jobs/:jobId/cancel',
  // M1.6: the caller's own wallet and payments (no shop), the public plan list, the gateway's
  // return and the fake gateway's page (development only), and the balance stream, which covers
  // only the caller's wallet and the shops they belong to.
  'GET /v1/me/credits',
  'GET /v1/me/credits/ledger',
  'POST /v1/me/payments',
  'GET /v1/plans',
  'GET /v1/payments/callback/:gateway',
  'GET /v1/payments/fake/:authority',
  'POST /v1/payments/fake/:authority/complete',
  'GET /v1/credits/stream',
  // M1.11 (ADR 0015): the caller's own notifications; a user only reads and marks their own.
  'GET /v1/me/notifications',
  'POST /v1/me/notifications/read-all',
  'POST /v1/me/notifications/:id/read',
  // M1.10 (Q193): WooCommerce posts the new API keys here; the one-time pairing code (made by the
  // shop's OWNER, 15 minutes) names the shop. The plugin's calls and the webhook carry no user
  // token: each is signed with its connection's own secret, and the connection names the shop
  // (woo-webhook.test.ts checks that one shop's secret never reaches another shop).
  'POST /v1/integrations/woocommerce/callback',
  'POST /v1/integrations/woocommerce/webhook',
  'GET /v1/integrations/woocommerce/plugin/status',
  'GET /v1/integrations/woocommerce/plugin/categories',
  'POST /v1/integrations/woocommerce/plugin/categories/suggest',
  'PUT /v1/integrations/woocommerce/plugin/categories',
  'POST /v1/integrations/woocommerce/plugin/sync',
  'POST /v1/integrations/woocommerce/plugin/sales-events', // M3.3: signed plugin call
  // ADR 0076: signed plugin call that only parses the uploaded size-chart file; reads no shop data.
  'POST /v1/integrations/woocommerce/plugin/size-charts/parse',
  'POST /v1/integrations/woocommerce/plugin/photoshoot',
  'GET /v1/integrations/woocommerce/plugin/photoshoot/:batchId',
  'POST /v1/integrations/woocommerce/plugin/photoshoot/:batchId/publish',
  // M2.1 public search across shops (ADR 0020): no login; returns only public products of
  // published shops from the search index, never shop data behind a membership. The anonymous
  // click report writes one search-log row by its id. Checked by search-public-only.test.ts.
  'GET /v1/public/search',
  'GET /v1/public/search/home',
  'POST /v1/public/search/click',
  // M3.1 (ADR 0029): the public stylist; reads public catalog data only, no shop context.
  'POST /v1/public/stylist',
  // Public catalog, city weather and bearer-link polls. Writes and AI purchases use the buyer JWT.
  'GET /v1/public/stylist/quote',
  'POST /v1/public/stylist/expert',
  'GET /v1/public/stylist/weather/:city',
  'POST /v1/public/stylist/polls',
  'GET /v1/public/stylist/polls/:id',
  'POST /v1/public/stylist/polls/:id',
  'POST /v1/public/stylist/feedback',
  'GET /v1/public/clusters/:id',
  // M2.2 visual search (ADR 0021): no login; a platform table without shop or person, and k-NN
  // over the same public index. Photo deletion is checked by visual-photo-deletion.test.ts.
  'POST /v1/public/visual-search',
  'POST /v1/public/visual-search/feedback',
  'POST /v1/public/visual-search/:id/submit',
  'GET /v1/public/visual-search/:id',
  'GET /v1/public/visual-search/:id/results',
  'GET /v1/public/products/:productId/similar',
  // Voice search (ADR 0086): no login; a platform table without shop or person, emptied within
  // seconds. Deletion of the recording is checked by voice-recording-deletion.test.ts.
  'GET /v1/public/voice-search',
  'POST /v1/public/voice-search',
  'POST /v1/public/voice-search/partial',
  'POST /v1/public/voice-search/feedback',
  // M2.4 «با چی ست کنم؟»: a storefront read by shop slug (same tenant transaction as the product
  // page), and a feedback write with ids and codes only.
  'GET /v1/public/shops/:slug/products/:productId/outfits',
  'POST /v1/public/outfit-feedback',
  // M2.6 (ADR 0025): the directory and public profile (ACTIVE shops, public facts only), the
  // payment facilitator's return (the authority names the order), and the host → shop lookup
  // for the web proxy and Caddy's TLS `ask` (slug only).
  'GET /v1/public/shops',
  'GET /v1/public/shops/:slug/profile',
  'GET /v1/public/orders/payments/callback',
  'GET /v1/public/domains',
  // M2.6 buyer account: the caller's own orders, wishlist, size profile and try-on history, by
  // the user id of the token; another buyer's order is 404 (storefront-orders.test.ts).
  'POST /v1/me/shops/:slug/orders',
  'GET /v1/me/orders',
  'GET /v1/me/orders/:orderId',
  'POST /v1/me/orders/:orderId/pay',
  'POST /v1/me/orders/:orderId/cancel',
  'POST /v1/me/orders/:orderId/rating',
  'GET /v1/me/wishlist',
  'GET /v1/me/wishlist/ids',
  'POST /v1/me/wishlist',
  'DELETE /v1/me/wishlist/:productId',
  // M4.2 (ADR 0037): the buyer's own closet (user id from the token; no shop data).
  'GET /v1/me/closet',
  'POST /v1/me/closet/link',
  'POST /v1/me/closet/photo',
  'POST /v1/me/closet/capsule',
  'DELETE /v1/me/closet/:itemId',
  // M4.6 (ADR 0041): family links, the caller's own (by their id and phone).
  'GET /v1/me/family',
  'POST /v1/me/family',
  'POST /v1/me/family/:linkId/accept',
  'DELETE /v1/me/family/:linkId',
  'POST /v1/me/family/:linkId/coordinate',
  // M4.4 (ADR 0039): the buyer's own agent plans (user id from the token; orders go through
  // OrdersService.create, which scopes every write to the shop).
  'POST /v1/me/agent/plans',
  'GET /v1/me/agent/plans',
  'GET /v1/me/agent/plans/:planId',
  'POST /v1/me/agent/plans/:planId/confirm',
  'POST /v1/me/style-memory/inspect',
  'GET /v1/me/style-memory',
  'PUT /v1/me/style-memory',
  'GET /v1/me/size-profile',
  'PUT /v1/me/size-profile',
  'DELETE /v1/me/size-profile',
  'GET /v1/me/tryon-history',
  'POST /v1/me/tryon-history/claim',
  'DELETE /v1/me/tryon-history',
  // M2.7 (ADR 0026): public feed export by the shop's public slug (ACTIVE shops that turned it
  // on; only public products), and widget v2 by a public site key, answered only to a registered
  // origin. integrations-isolation.test.ts checks both.
  'GET /v1/public/feeds/:slug/:file',
  'GET /v1/public/widget/v2.js',
  'GET /v1/public/widget/v2/target',
  // M2.7 seller REST API: the shop comes from the API key, never from the URL
  // (integrations-isolation.test.ts: a key of shop A never reaches shop B).
  'GET /v1/api/me',
  'GET /v1/api/products',
  'GET /v1/api/products/by-external/:externalId',
  'PUT /v1/api/products/by-external/:externalId',
  'GET /v1/api/products/:productId',
  'POST /v1/api/products',
  'PATCH /v1/api/products/:productId',
  'DELETE /v1/api/products/:productId',
  'PUT /v1/api/products/:productId/variants',
  'PUT /v1/api/products/:productId/measurements',
  'PUT /v1/api/products/:productId/attributes',
  'GET /v1/api/jobs/:jobId',
  'POST /v1/api/studio/precheck',
  'POST /v1/api/studio/jobs',
  // M3.5 (ADR 0033) platform API v2: the shop comes from the key, the end user from a hash of the
  // key and the integrator's end-user id (integrations-isolation.test.ts). openapi.json is the
  // public description of the API, no data.
  'GET /v2/openapi.json',
  'GET /v2/me',
  'POST /v2/studio/jobs',
  'GET /v2/jobs/:jobId',
  'POST /v2/tryon/photos',
  'POST /v2/tryon/photos/:photoId/check',
  'POST /v2/tryon/photos/:photoId/delete',
  'POST /v2/tryon/jobs',
  'POST /v2/tryon/jobs/:jobId',
  'POST /v2/size/advice',
  'GET /v2/search',
  'POST /v2/stylist',
  'GET /v2/usage',
  // M3.6 (ADR 0034): published seasonal trend reports — aggregated, anonymous platform data with
  // no shop in it (trends-anonymity.test.ts).
  'GET /v1/public/trends/reports',
  'GET /v1/public/trends/reports/:season',
]);

let api: TestApi;
let db: PrismaClient;
let attacker: { token: string; userId: string };
let shopA: string;
let victim: {
  shopId: string;
  ownerId: string;
  editorId: string;
  productId: string;
  mediaId: string;
  jobId: string;
};

async function call(
  method: string,
  path: string,
  token: string,
  body?: unknown,
): Promise<{ status: number; json: unknown }> {
  const headers: Record<string, string> = { authorization: `Bearer ${token}` };
  let payload: FormData | string | undefined;
  if (body instanceof FormData) {
    payload = body;
  } else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${api.baseUrl}${path}`, { method, headers, body: payload });
  const text = await res.text();
  return { status: res.status, json: text ? (JSON.parse(text) as unknown) : null };
}

/** A body that would succeed if the guard let it through, so a leak would show as a change. */
function bodyFor(route: RouteInfo): unknown {
  switch (`${route.method} ${route.path}`) {
    case 'PATCH /v1/shops/:shopId':
      return { name: 'hacked', slug: 'hacked-slug', brandColor: '#000000' };
    case 'POST /v1/shops/:shopId/members':
      return { phone: '09350000999', role: 'EDITOR' };
    case 'PUT /v1/shops/:shopId/channels':
      return { channels: [{ type: 'TELEGRAM', value: '@attacker' }] };
    case 'POST /v1/shops/:shopId/logo': {
      const form = new FormData();
      form.append('file', new Blob([PNG], { type: 'image/png' }), 'x.png');
      return form;
    }
    case 'POST /v1/shops/:shopId/products':
      return { title: 'hacked product', categoryId: 'crit.top', gender: 'UNISEX' };
    case 'PATCH /v1/shops/:shopId/products/:productId':
      return { title: 'hacked', status: 'ARCHIVED' };
    case 'PUT /v1/shops/:shopId/products/:productId/variants':
      return { variants: [{ colorName: 'hack', size: 'M', priceRial: '1000000' }] };
    case 'PUT /v1/shops/:shopId/products/:productId/measurements':
      return { values: [] };
    case 'PUT /v1/shops/:shopId/products/:productId/attributes':
      return { attributes: { fit: 'OVERSIZED' } };
    case 'POST /v1/shops/:shopId/products/import-csv': {
      const form = new FormData();
      const csv = 'title,category,gender,color,size,price_toman\nhack,crit.top,UNISEX,x,M,100000\n';
      form.append('file', new Blob([csv], { type: 'text/csv' }), 'x.csv');
      return form;
    }
    case 'POST /v1/shops/:shopId/media/upload-url':
      return { contentType: 'image/png', bytes: 10 };
    case 'PATCH /v1/shops/:shopId/media/:mediaId':
      return { position: 7, colorName: null, productId: null };
    default:
      return route.method === 'GET' || route.method === 'DELETE' ? undefined : {};
  }
}

async function snapshot(shopId: string) {
  return {
    shop: await db.shop.findUniqueOrThrow({ where: { id: shopId } }),
    channels: await db.messengerChannel.findMany({
      where: { shopId },
      orderBy: { position: 'asc' },
    }),
    members: await db.shopMember.findMany({ where: { shopId }, orderBy: { userId: 'asc' } }),
    audit: await db.auditLog.count({ where: { shopId } }),
    products: await db.product.findMany({ where: { shopId }, orderBy: { id: 'asc' } }),
    variants: await db.variant.findMany({ where: { shopId }, orderBy: { id: 'asc' } }),
    attributes: await db.productAttribute.findMany({ where: { shopId }, orderBy: { id: 'asc' } }),
    measurements: await db.garmentMeasurement.findMany({
      where: { shopId },
      orderBy: { id: 'asc' },
    }),
    media: await db.media.findMany({ where: { shopId }, orderBy: { id: 'asc' } }),
    jobs: await db.job.count({ where: { shopId } }),
    orders: await db.order.findMany({ where: { shopId }, orderBy: { id: 'asc' } }),
    domain: await db.shopDomain.findMany({ where: { shopId } }),
  };
}

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));

  attacker = await api.login('+989350000001');
  const owner = await api.login('+989350000002');
  const editor = await api.login('+989350000003');

  const a = await call('POST', '/v1/shops', attacker.token, {
    name: 'فروشگاه الف',
    slug: 'iso-shop-a',
  });
  expect(a).toMatchObject({ status: 201 });
  shopA = (a.json as { id: string }).id;
  const b = await call('POST', '/v1/shops', owner.token, { name: 'فروشگاه ب', slug: 'iso-shop-b' });
  expect(b).toMatchObject({ status: 201 });
  const shopB = (b.json as { id: string }).id;
  const invited = await call('POST', `/v1/shops/${shopB}/members`, owner.token, {
    phone: '09350000003',
    role: 'EDITOR',
  });
  expect(invited).toMatchObject({ status: 201 });
  const channels = await call('PUT', `/v1/shops/${shopB}/channels`, owner.token, {
    channels: [{ type: 'WHATSAPP', value: '09121234567' }],
  });
  expect(channels.status).toBe(200);
  await db.category.create({
    data: {
      id: 'crit.top',
      nameFa: 'بالاتنه آزمایشی',
      garmentKind: 'TOP',
      consumerTryOnAllowed: true,
      measurementKeys: ['length'],
    },
  });
  const product = await call('POST', `/v1/shops/${shopB}/products`, owner.token, {
    title: 'محصول قربانی',
    categoryId: 'crit.top',
    gender: 'UNISEX',
  });
  expect(product.status).toBe(201);
  const productId = (product.json as { id: string }).id;
  expect(
    (
      await call('PUT', `/v1/shops/${shopB}/products/${productId}/variants`, owner.token, {
        variants: [{ colorName: 'آبی', size: 'M', priceRial: '1000000' }],
      })
    ).status,
  ).toBe(200);
  const media = await call('POST', `/v1/shops/${shopB}/media/upload-url`, owner.token, {
    contentType: 'image/png',
    bytes: 10,
    productId,
  });
  expect(media.status).toBe(201);
  await api.fund({ shopId: shopB }, 50);
  victim = {
    shopId: shopB,
    ownerId: owner.userId,
    editorId: editor.userId,
    productId,
    mediaId: (media.json as { mediaId: string }).mediaId,
    jobId: (
      await api.createAiJob(shopB, {
        type: 'STUDIO_DRESS',
        input: {
          refs: [{ mediaId: (media.json as { mediaId: string }).mediaId, role: 'GARMENT' }],
          structured: { category: 'crit.top' },
        },
      })
    ).id,
  };
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

describe('Tenant isolation over HTTP (all seller endpoints)', () => {
  it('every route is either a seller route with @ShopRole or an explicitly listed exception', () => {
    const routes = api.routes();
    expect(routes.length).toBeGreaterThan(NOT_SHOP_SCOPED.size);
    for (const r of routes) {
      const key = `${r.method} ${r.path}`;
      // Central console (Q113, M1.11): platform-role routes, not shop routes. Each one must carry
      // a platform role; admin-access.test.ts checks USER, SUPPORT, session and IP on all of them.
      if (r.path.startsWith('/v1/admin/')) {
        expect({ key, platformRole: r.platformRole !== null, shopRole: r.shopRole }).toEqual({
          key,
          platformRole: true,
          shopRole: null,
        });
        continue;
      }
      if (NOT_SHOP_SCOPED.has(key)) {
        expect({ key, shopRole: r.shopRole }).toEqual({ key, shopRole: null });
        continue;
      }
      expect({ key, scoped: r.path.startsWith('/v1/shops/:shopId') }).toEqual({
        key,
        scoped: true,
      });
      expect({ key, shopRole: r.shopRole !== null, guard: r.shopRoleGuard }).toEqual({
        key,
        shopRole: true,
        guard: true,
      });
    }
  });

  it('covers at least the M1.2, M1.3 and M1.4 seller endpoints', () => {
    const keys = api.routes().map((r) => `${r.method} ${r.path}`);
    for (const expected of [
      'GET /v1/shops/:shopId',
      'PATCH /v1/shops/:shopId',
      'POST /v1/shops/:shopId/logo',
      'DELETE /v1/shops/:shopId/logo',
      'GET /v1/shops/:shopId/members',
      'POST /v1/shops/:shopId/members',
      'DELETE /v1/shops/:shopId/members/:userId',
      'GET /v1/shops/:shopId/channels',
      'PUT /v1/shops/:shopId/channels',
      'GET /v1/shops/:shopId/products',
      'POST /v1/shops/:shopId/products',
      'GET /v1/shops/:shopId/products/:productId',
      'PATCH /v1/shops/:shopId/products/:productId',
      'DELETE /v1/shops/:shopId/products/:productId',
      'PUT /v1/shops/:shopId/products/:productId/variants',
      'PUT /v1/shops/:shopId/products/:productId/measurements',
      'PUT /v1/shops/:shopId/products/:productId/attributes',
      'POST /v1/shops/:shopId/products/import-csv',
      'POST /v1/shops/:shopId/media/upload-url',
      'POST /v1/shops/:shopId/media/:mediaId/complete',
      'GET /v1/shops/:shopId/media/:mediaId',
      'PATCH /v1/shops/:shopId/media/:mediaId',
      'DELETE /v1/shops/:shopId/media/:mediaId',
      'POST /v1/shops/:shopId/publish',
      'POST /v1/shops/:shopId/unpublish',
      'GET /v1/shops/:shopId/products/:productId/social-kit',
    ]) {
      expect(keys).toContain(expected);
    }
  });

  it('a member of shop A gets 404 SHOP_NOT_FOUND on every seller route of shop B, and B is unchanged', async () => {
    const before = await snapshot(victim.shopId);
    const seller = api.routes().filter((r) => r.path.startsWith('/v1/shops/:shopId'));
    expect(seller.length).toBeGreaterThan(0);
    for (const route of seller) {
      // B's real ids: a missing guard would act on B's data and show in the snapshot.
      const ids: Record<string, string> = {
        shopId: victim.shopId,
        userId: victim.editorId,
        productId: victim.productId,
        mediaId: victim.mediaId,
      };
      const path = route.path.replace(/:(\w+)/g, (_, name: string) => ids[name] ?? 'x');
      const res = await call(route.method, path, attacker.token, bodyFor(route));
      expect({
        route: `${route.method} ${route.path}`,
        status: res.status,
        json: res.json,
      }).toEqual({
        route: `${route.method} ${route.path}`,
        status: 404,
        json: { error: expect.objectContaining({ code: 'SHOP_NOT_FOUND' }) as unknown },
      });
    }
    expect(await snapshot(victim.shopId)).toEqual(before);
  });

  it('shop A’s own routes still work for its owner (the 404s above are isolation, not breakage)', async () => {
    const res = await call('GET', `/v1/shops/${shopA}`, attacker.token);
    expect(res.status).toBe(200);
    const channels = await call('PUT', `/v1/shops/${shopA}/channels`, attacker.token, {
      channels: [{ type: 'TELEGRAM', value: '@shop_a_tg' }],
    });
    expect(channels.status).toBe(200);
  });

  it('shop A cannot reach B’s product or image through its own shop path', async () => {
    const product = await call(
      'GET',
      `/v1/shops/${shopA}/products/${victim.productId}`,
      attacker.token,
    );
    expect(product).toMatchObject({ status: 404, json: { error: { code: 'PRODUCT_NOT_FOUND' } } });
    const complete = await call(
      'POST',
      `/v1/shops/${shopA}/media/${victim.mediaId}/complete`,
      attacker.token,
    );
    expect(complete).toMatchObject({ status: 404, json: { error: { code: 'MEDIA_NOT_FOUND' } } });
    const attach = await call('POST', `/v1/shops/${shopA}/media/upload-url`, attacker.token, {
      contentType: 'image/png',
      bytes: 10,
      productId: victim.productId,
    });
    expect(attach).toMatchObject({ status: 404, json: { error: { code: 'PRODUCT_NOT_FOUND' } } });
    const move = await call('PATCH', `/v1/shops/${shopA}/media/${victim.mediaId}`, attacker.token, {
      productId: null,
    });
    expect(move.status).toBe(404);
  });

  it('a member of shop A gets 404 JOB_NOT_FOUND on every job route for B’s job, and it is unchanged', async () => {
    const before = await db.job.findUniqueOrThrow({ where: { id: victim.jobId } });
    const jobRoutes = api.routes().filter((r) => r.path.startsWith('/v1/jobs/'));
    expect(jobRoutes.map((r) => `${r.method} ${r.path}`).sort()).toEqual([
      'GET /v1/jobs/:jobId',
      'GET /v1/jobs/:jobId/events',
      'POST /v1/jobs/:jobId/cancel',
    ]);
    for (const route of jobRoutes) {
      const res = await call(
        route.method,
        route.path.replace(':jobId', victim.jobId),
        attacker.token,
      );
      expect({ route: route.path, status: res.status, json: res.json }).toEqual({
        route: route.path,
        status: 404,
        json: { error: expect.objectContaining({ code: 'JOB_NOT_FOUND' }) as unknown },
      });
    }
    expect(await db.job.findUniqueOrThrow({ where: { id: victim.jobId } })).toEqual(before);
    // B's own owner still sees it (the 404s are isolation, not breakage).
    const owner = await api.login('+989350000002');
    const own = await call('GET', `/v1/jobs/${victim.jobId}`, owner.token);
    expect(own).toMatchObject({ status: 200, json: { id: victim.jobId, status: 'QUEUED' } });
  });

  it('GET /v1/shops/mine never lists another shop', async () => {
    const res = await call('GET', '/v1/shops/mine', attacker.token);
    const ids = (res.json as { shops: { id: string }[] }).shops.map((s) => s.id);
    expect(ids).toEqual([shopA]);
  });
});
