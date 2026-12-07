// M2.1 acceptance 1: P95 search latency < 400 ms on 500,000 documents.
// Loads the seeded synthetic corpus into its own index (never the app's alias) and replays the 100
// judged queries with the exact bodies the API sends (parser, filters, ranking, collapse, facets).
//
//   OPENSEARCH_URL=http://localhost:9200 pnpm --filter @stylist/api bench:search -- \
//     --docs 500000 --requests 3000 --concurrency 8 [--reuse] [--drop]
//
// Run on a machine sized like production (staging); record the result in docs/PROGRESS.md (M2.1).
import { parseArgs } from 'node:util';
import { CATEGORY_SEED } from '@stylist/db/seed-data';
import { baseSynonyms, indexBody } from '../../src/modules/search/analysis';
import { parseQuery } from '../../src/modules/search/query-parser';
import { buildSearchBody } from '../../src/modules/search/ranking';
import { corpus } from './corpus';
import { QUERIES } from './queries';

const say = (line: string) => process.stdout.write(`${line}\n`);

const { values } = parseArgs({
  options: {
    docs: { type: 'string', default: '500000' },
    requests: { type: 'string', default: '3000' },
    concurrency: { type: 'string', default: '8' },
    index: { type: 'string', default: 'bench-products' },
    reuse: { type: 'boolean', default: false },
    drop: { type: 'boolean', default: false },
  },
});
const base = (process.env.OPENSEARCH_URL ?? 'http://localhost:9200').replace(/\/+$/, '');
const auth =
  process.env.OPENSEARCH_USER && process.env.OPENSEARCH_PASSWORD
    ? `Basic ${Buffer.from(`${process.env.OPENSEARCH_USER}:${process.env.OPENSEARCH_PASSWORD}`).toString('base64')}`
    : null;
const index = values.index;
const docs = Number(values.docs);
const requests = Number(values.requests);
const concurrency = Number(values.concurrency);

async function os(method: string, path: string, body?: string, ndjson = false): Promise<unknown> {
  const headers: Record<string, string> = {
    'content-type': ndjson ? 'application/x-ndjson' : 'application/json',
  };
  if (auth) headers.authorization = auth;
  const res = await fetch(`${base}${path}`, { method, headers, body });
  const text = await res.text();
  if (!res.ok && res.status !== 404) throw new Error(`${method} ${path}: ${String(res.status)}`);
  return text ? (JSON.parse(text) as unknown) : null;
}

async function load(): Promise<void> {
  await os('DELETE', `/${index}`);
  const body = indexBody(baseSynonyms()) as { settings: Record<string, unknown> };
  // Bulk load: no refresh until the end (the live index refreshes every second).
  body.settings.refresh_interval = '-1';
  await os('PUT', `/${index}`, JSON.stringify(body));
  const started = Date.now();
  let batch: string[] = [];
  let n = 0;
  for (const item of corpus(docs)) {
    batch.push(JSON.stringify({ index: { _id: item.doc.productId } }), JSON.stringify(item.doc));
    n++;
    if (batch.length >= 4000) {
      const r = (await os('POST', `/${index}/_bulk`, `${batch.join('\n')}\n`, true)) as {
        errors: boolean;
      };
      if (r.errors) throw new Error('bulk errors');
      batch = [];
      if (n % 50_000 === 0) say(`indexed ${String(n)}`);
    }
  }
  if (batch.length > 0) await os('POST', `/${index}/_bulk`, `${batch.join('\n')}\n`, true);
  await os('PUT', `/${index}/_settings`, JSON.stringify({ index: { refresh_interval: '1s' } }));
  await os('POST', `/${index}/_refresh`);
  await os('POST', `/${index}/_forcemerge?max_num_segments=5`);
  say(`indexed ${String(n)} in ${String(Math.round((Date.now() - started) / 1000))} s`);
}

function bodyFor(q: string): string {
  const parsed = parseQuery(q, { categories: CATEGORY_SEED });
  const body = buildSearchBody(
    { ...parsed, fitStrict: false },
    { sort: 'relevance', from: 0, size: 24, now: new Date(), facets: true },
  );
  (body.collapse as Record<string, unknown>).inner_hits = { name: 'offers', size: 0 };
  return JSON.stringify(body);
}

function pct(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0;
}

async function bench(): Promise<void> {
  const bodies = QUERIES.map((q) => bodyFor(q.q));
  // Warm-up: every query once (caches as in a running server).
  for (const b of bodies) await os('POST', `/${index}/_search`, b);
  const times: number[] = [];
  let next = 0;
  const worker = async () => {
    while (next < requests) {
      const b = bodies[next++ % bodies.length] ?? '';
      const t0 = performance.now();
      await os('POST', `/${index}/_search`, b);
      times.push(performance.now() - t0);
    }
  };
  const started = performance.now();
  await Promise.all(Array.from({ length: concurrency }, worker));
  const seconds = (performance.now() - started) / 1000;
  times.sort((a, b) => a - b);
  const count = (await os('GET', `/${index}/_count`)) as { count: number };
  say(
    JSON.stringify(
      {
        documents: count.count,
        requests: times.length,
        concurrency,
        rps: Math.round(times.length / seconds),
        p50Ms: Math.round(pct(times, 50)),
        p95Ms: Math.round(pct(times, 95)),
        p99Ms: Math.round(pct(times, 99)),
        pass: pct(times, 95) < 400,
      },
      null,
      2,
    ),
  );
}

async function main(): Promise<void> {
  if (!values.reuse) await load();
  await bench();
  if (values.drop) await os('DELETE', `/${index}`);
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
