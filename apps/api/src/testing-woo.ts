// Test-only fake of a seller's WooCommerce site (REST v3 + the plugin's handshake), for the
// M1.10 integration and critical tests. Never imported by main.ts.
import { type IncomingMessage, type Server, type ServerResponse, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeWooProduct {
  id: number;
  name: string;
  status?: string;
  type?: 'simple' | 'variable';
  description?: string;
  date_modified_gmt?: string;
  sku?: string;
  regular_price?: string;
  sale_price?: string;
  price?: string;
  stock_quantity?: number | null;
  stock_status?: string;
  categories?: { id: number; name: string }[];
  images?: { id: number; src: string; name?: string }[];
  attributes?: { id: number; name: string; options: string[]; variation?: boolean }[];
  meta_data?: { key: string; value: unknown }[];
}

export interface FakeWooVariation {
  id: number;
  regular_price: string;
  sale_price?: string;
  stock_quantity?: number | null;
  stock_status?: string;
  sku?: string;
  attributes: { id: number; name: string; option: string }[];
  meta_data?: { key: string; value: unknown }[];
}

export interface FakeWoo {
  url: string;
  key: string;
  secret: string;
  currency: string;
  products: Map<number, FakeWooProduct>;
  variations: Map<number, FakeWooVariation[]>;
  /** Bytes served for every /img/... path (null → 404). */
  image: Buffer | null;
  /** Last handshake body the platform sent. */
  handshake: { connectionId: string; secret: string; platformUrl: string; panelUrl: string } | null;
  /** Every request as "METHOD /path?query". */
  log: string[];
  /** Answer every REST call with this status (health and retry tests); null = normal. */
  failWith: number | null;
  /** Answer this many calls with 429 + Retry-After: 0 first. */
  rateLimitNext: number;
  /** Pushed image srcs per product (PUT /products/:id). */
  pushed: Map<number, string[]>;
  close(): Promise<void>;
}

const PER_PAGE_MAX = 100;

function send(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? (JSON.parse(text) as unknown) : null;
}

export async function startFakeWoo(
  opts: { currency?: string; image?: Buffer | null } = {},
): Promise<FakeWoo> {
  let nextMediaId = 90_000;
  let baseUrl = '';
  const state = {
    key: 'ck_fake_0123456789abcdef',
    secret: 'cs_fake_0123456789abcdef',
    currency: opts.currency ?? 'IRT',
    products: new Map<number, FakeWooProduct>(),
    variations: new Map<number, FakeWooVariation[]>(),
    image: opts.image ?? null,
    handshake: null as FakeWoo['handshake'],
    log: [] as string[],
    failWith: null as number | null,
    rateLimitNext: 0,
    pushed: new Map<number, string[]>(),
  };

  const productJson = (p: FakeWooProduct) => ({
    status: 'publish',
    type: 'simple',
    description: '',
    short_description: '',
    sku: '',
    price: p.regular_price ?? '',
    sale_price: '',
    stock_status: 'instock',
    categories: [],
    images: [],
    attributes: [],
    meta_data: [],
    date_modified_gmt: '2026-12-01T10:00:00',
    ...p,
    variations: (state.variations.get(p.id) ?? []).map((v) => v.id),
  });

  const server: Server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://fake');
      state.log.push(`${req.method} ${url.pathname}${url.search}`);
      if (url.pathname.startsWith('/img/')) {
        if (!state.image) {
          send(res, 404, { code: 'not_found' });
          return;
        }
        res.writeHead(200, {
          'content-type': 'image/jpeg',
          'content-length': String(state.image.length),
        });
        return res.end(state.image);
      }
      if (url.pathname === '/wp-json/wc-fashion-ai/v1/handshake' && req.method === 'POST') {
        state.handshake = (await readBody(req)) as FakeWoo['handshake'];
        send(res, 200, { ok: true, pluginVersion: '0.1.0' });
        return;
      }
      const auth = Buffer.from(`${state.key}:${state.secret}`).toString('base64');
      if (req.headers.authorization !== `Basic ${auth}`) {
        send(res, 401, { code: 'woocommerce_rest_cannot_view' });
        return;
      }
      if (state.rateLimitNext > 0) {
        state.rateLimitNext--;
        send(res, 429, { code: 'too_many' }, { 'retry-after': '0' });
        return;
      }
      if (state.failWith !== null) {
        send(res, state.failWith, { code: 'error' });
        return;
      }

      if (url.pathname === '/wp-json/wc/v3/settings/general/woocommerce_currency') {
        send(res, 200, { id: 'woocommerce_currency', value: state.currency });
        return;
      }
      if (url.pathname === '/wp-json/wc/v3/products' && req.method === 'GET') {
        const page = Number(url.searchParams.get('page') ?? '1');
        const per = Math.min(PER_PAGE_MAX, Number(url.searchParams.get('per_page') ?? '10'));
        const all = [...state.products.values()]
          .filter((p) => (p.status ?? 'publish') !== 'trash')
          .sort((a, b) => a.id - b.id);
        const pages = Math.max(1, Math.ceil(all.length / per));
        send(res, 200, all.slice((page - 1) * per, page * per).map(productJson), {
          'x-wp-total': String(all.length),
          'x-wp-totalpages': String(pages),
        });
        return;
      }
      const one = /^\/wp-json\/wc\/v3\/products\/(\d+)(\/variations)?$/.exec(url.pathname);
      if (one) {
        const id = Number(one[1]);
        const p = state.products.get(id);
        if (!p) {
          send(res, 404, { code: 'woocommerce_rest_product_invalid_id' });
          return;
        }
        if (one[2]) {
          const list = state.variations.get(id) ?? [];
          send(
            res,
            200,
            list.map((v) => ({
              status: 'publish',
              price: v.regular_price,
              stock_status: 'instock',
              meta_data: [],
              ...v,
            })),
            { 'x-wp-totalpages': '1' },
          );
          return;
        }
        if (req.method === 'PUT') {
          const body = (await readBody(req)) as {
            images?: ({ id: number } | { src: string; name: string })[];
          };
          const images = (body.images ?? []).map((img) => {
            if ('id' in img)
              return p.images?.find((x) => x.id === img.id) ?? { id: img.id, src: '' };
            state.pushed.set(id, [...(state.pushed.get(id) ?? []), img.src]);
            return {
              id: ++nextMediaId,
              src: `${baseUrl}/img/pushed-${nextMediaId}.jpg`,
              name: img.name,
            };
          });
          p.images = images;
          p.date_modified_gmt = new Date().toISOString().slice(0, 19);
          send(res, 200, productJson(p));
          return;
        }
        send(res, 200, productJson(p));
        return;
      }
      send(res, 404, { code: 'rest_no_route' });
    })().catch(() => {
      send(res, 500, { code: 'fake_error' });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  baseUrl = `http://127.0.0.1:${port}`;
  const fake = Object.assign(state, {
    url: baseUrl,
    close: () =>
      new Promise<void>((r) =>
        server.close(() => {
          r();
        }),
      ),
  });
  return fake;
}
