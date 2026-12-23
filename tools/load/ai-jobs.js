// M1.12 task 1: 50 concurrent AI studio jobs. Only against a stack whose worker runs with
// FAKE_PROVIDER=true (no real provider is called, no cost):
//   k6 run -e BASE_URL=http://localhost:3000 -e TOKEN=... -e SHOP_ID=... -e PRODUCT_ID=... \
//          tools/load/ai-jobs.js
// TOKEN: a seller access token (OWNER or EDITOR). PRODUCT_ID: an ACTIVE product with a front
// photo. The shop needs at least 50 × the DRESS price in credits (grant them in /admin/credits).
// Measures job creation latency and time until every job reaches a final status.
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend, Counter } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://localhost:3000';
const auth = { Authorization: `Bearer ${__ENV.TOKEN}`, 'Content-Type': 'application/json' };
const toFinal = new Trend('job_seconds_to_final', true);
const failed = new Counter('jobs_failed');
const FINAL = ['SUCCEEDED', 'NEEDS_REVIEW', 'FAILED', 'CANCELED'];

export const options = {
  scenarios: {
    jobs: { executor: 'per-vu-iterations', vus: 50, iterations: 1, maxDuration: '20m' },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{kind:create}': ['p(95)<1000'],
    job_seconds_to_final: ['p(95)<600000'],
    jobs_failed: ['count==0'],
  },
};

export default function () {
  const started = Date.now();
  const res = http.post(
    `${BASE}/v1/shops/${__ENV.SHOP_ID}/studio/jobs`,
    JSON.stringify({ tool: 'DRESS', productId: __ENV.PRODUCT_ID, personaId: 'public-persona-f3' }),
    {
      headers: { ...auth, 'Idempotency-Key': `load-${__VU}-${started}` },
      tags: { kind: 'create' },
    },
  );
  if (!check(res, { 'job created': (r) => r.status === 201 })) return;
  const id = res.json('id');
  for (;;) {
    sleep(3);
    const j = http.get(`${BASE}/v1/jobs/${id}`, { headers: auth, tags: { kind: 'poll' } });
    const status = j.json('status');
    if (FINAL.includes(status)) {
      toFinal.add(Date.now() - started);
      if (status === 'FAILED') failed.add(1);
      return;
    }
  }
}
