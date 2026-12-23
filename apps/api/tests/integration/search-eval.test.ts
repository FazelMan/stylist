// docs/phases/phase-2-discovery.md M2.1 acceptance: the 100 test queries with judged relevance
// (nDCG@10) run in CI. A seeded synthetic corpus goes straight into a real OpenSearch 3.10 index
// (same mappings, analyzers and synonyms as production); every query goes through the public API
// (parser, filters, ranking). The gate fails when quality drops below the recorded baseline.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { SearchResponse } from '@stylist/contracts';
import { createPrismaClient } from '@stylist/db';
import request from 'supertest';
import { z } from 'zod';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { OpenSearchClient } from '../../src/modules/search/opensearch.client';
import { type CorpusItem, type Truth, corpus } from '../search-eval/corpus';
import { grade, ndcgAt } from '../search-eval/judge';
import { QUERIES } from '../search-eval/queries';
import { type TestApp, startApp } from './app';
import { emptySearchIndex } from './search-isolation';

/** Documents in the CI corpus (the 500k benchmark lives in tests/search-eval/bench.ts). */
const SIZE = 3000;
/**
 * [پیکربندی] Baseline: mean nDCG@10 measured when the gate was introduced (see PROGRESS M2.1),
 * minus a small margin. Raise it when ranking improves; never lower it without a PROGRESS note.
 */
const MIN_MEAN_NDCG = 0.92;
/** No single query may collapse completely. */
const MIN_QUERY_NDCG = 0.2;

let t: TestApp;
const truth = new Map<string, Truth>();
const items: CorpusItem[] = [];

beforeAll(async () => {
  t = await startApp({
    OPENSEARCH_URL: inject('opensearchUrl'),
    OPENSEARCH_INDEX_PREFIX: 'itest-eval',
  });
  const db = createPrismaClient(inject('databaseUrl'));
  const indexer = await emptySearchIndex(t.app, db);
  await db.$disconnect();
  const os = t.app.get(OpenSearchClient);
  for (const item of corpus(SIZE)) {
    items.push(item);
    truth.set(item.doc.productId, item.truth);
  }
  for (let i = 0; i < items.length; i += 1000) {
    const lines = items
      .slice(i, i + 1000)
      .flatMap((it) => [
        JSON.stringify({ index: { _index: os.alias, _id: it.doc.productId } }),
        JSON.stringify(it.doc),
      ]);
    await os.request(
      'POST',
      '/_bulk',
      z.object({ errors: z.literal(false) }).loose(),
      `${lines.join('\n')}\n`,
      { ndjson: true },
    );
  }
  await indexer.refresh();
}, 120_000);

afterAll(async () => {
  await t.app.close();
});

describe('search quality gate (M2.1 acceptance 2)', () => {
  it(`${String(QUERIES.length)} judged queries reach the nDCG@10 baseline`, async () => {
    expect(QUERIES).toHaveLength(100);
    const rows: { q: string; ndcg: number; total: number }[] = [];
    for (const query of QUERIES) {
      const res = await request(t.app.getHttpServer())
        .get('/v1/public/search')
        .query({ q: query.q, limit: 10 })
        .expect(200);
      const body = res.body as SearchResponse;
      const returned = body.items.map((h) => {
        const tr = truth.get(h.productId);
        return tr ? grade(tr, query.want) : 0;
      });
      const all = items.map((it) => grade(it.truth, query.want));
      rows.push({ q: query.q, ndcg: ndcgAt(returned, all, 10), total: body.total });
    }
    const mean = rows.reduce((s, r) => s + r.ndcg, 0) / rows.length;
    const worst = [...rows].sort((a, b) => a.ndcg - b.ndcg).slice(0, 10);
    const report = {
      at: new Date().toISOString(),
      corpus: SIZE,
      queries: rows.length,
      meanNdcgAt10: Math.round(mean * 1000) / 1000,
      worst: worst.map((w) => ({ ...w, ndcg: Math.round(w.ndcg * 1000) / 1000 })),
    };
    // Kept for PROGRESS and the CI artifact; the gate is the assertion below.
    if (process.env.SEARCH_EVAL_REPORT) {
      writeFileSync(path.resolve(process.env.SEARCH_EVAL_REPORT), JSON.stringify(report, null, 2));
    }
    process.stdout.write(`search-eval mean nDCG@10 = ${report.meanNdcgAt10.toFixed(3)}
`);
    expect(mean, JSON.stringify(report, null, 2)).toBeGreaterThanOrEqual(MIN_MEAN_NDCG);
    for (const r of rows) expect(r.ndcg, r.q).toBeGreaterThanOrEqual(MIN_QUERY_NDCG);
  }, 120_000);
});
