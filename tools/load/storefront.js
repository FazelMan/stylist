// M1.12 task 1: 200 concurrent shoppers on one storefront (pages and the public API).
// Run on a staging copy, never on production data:
//   k6 run -e BASE_URL=https://staging.example -e SHOP_SLUG=demo tools/load/storefront.js
// The shop must be published and have ACTIVE products. Pass/fail thresholds are below.
import http from 'k6/http';
import { check, group, sleep } from 'k6';

const BASE = __ENV.BASE_URL || 'http://localhost:3000';
const SLUG = __ENV.SHOP_SLUG || 'demo';

export const options = {
  scenarios: {
    shoppers: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '1m', target: 200 },
        { duration: '5m', target: 200 },
        { duration: '30s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{kind:page}': ['p(95)<1500'],
    'http_req_duration{kind:api}': ['p(95)<500'],
  },
};

export function setup() {
  const res = http.get(`${BASE}/v1/public/shops/${SLUG}/products`);
  check(res, { 'product list 200': (r) => r.status === 200 });
  const ids = (res.json('items') || []).map((p) => p.id);
  if (ids.length === 0) throw new Error(`shop ${SLUG} has no ACTIVE products`);
  return { ids };
}

export default function (data) {
  const id = data.ids[Math.floor(Math.random() * data.ids.length)];
  group('shop page', () => {
    const r = http.get(`${BASE}/s/${SLUG}`, { tags: { kind: 'page' } });
    check(r, { 'shop 200': (x) => x.status === 200 });
  });
  sleep(1 + Math.random() * 2);
  group('browse', () => {
    const r = http.get(`${BASE}/v1/public/shops/${SLUG}/products`, {
      tags: { kind: 'api' },
    });
    check(r, { 'list 200': (x) => x.status === 200 });
  });
  sleep(1 + Math.random() * 2);
  group('product page', () => {
    const r = http.get(`${BASE}/s/${SLUG}/p/${id}`, { tags: { kind: 'page' } });
    check(r, { 'product 200': (x) => x.status === 200 });
    http.get(`${BASE}/v1/public/tryon/availability/${SLUG}/${id}`, { tags: { kind: 'api' } });
  });
  sleep(2 + Math.random() * 3);
}
