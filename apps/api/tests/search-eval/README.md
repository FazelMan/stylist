# Search evaluation (M2.1)

Two acceptance items of `docs/phases/phase-2-discovery.md` M2.1 live here.

| File                                 | What                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `corpus.ts`                          | Seeded synthetic catalog: 16 garment categories, seller-style titles (synonyms, Arabic ي/ك, missing ZWNJ, Finglish), colors, fits, materials, patterns, occasions, sizes, prices. Each document keeps its structured truth beside it.                                                                                        |
| `queries.ts`                         | The 100 test queries, each with the judge's reading of what the shopper wants (`Want`).                                                                                                                                                                                                                                      |
| `judge.ts`                           | Graded relevance 0–3 from the truth (hard: category, gender, size, price; soft: color, fit, material, pattern, occasion) and nDCG@10.                                                                                                                                                                                        |
| `../integration/search-eval.test.ts` | **Quality gate in CI**: 3,000 documents into a real OpenSearch 3.10 index (production mappings, analyzers, synonyms), every query through `GET /v1/public/search`, mean nDCG@10 ≥ the recorded baseline and no query below 0.2. `SEARCH_EVAL_REPORT=<file>` writes the report (CI uploads it as the `search-eval` artifact). |
| `bench.ts`                           | **Latency benchmark**: 500,000 documents into a separate index (`bench-products`), the 100 queries replayed with the exact bodies the API sends; prints P50/P95/P99 and `pass` (P95 < 400 ms).                                                                                                                               |

```bash
OPENSEARCH_URL=http://localhost:9200 pnpm --filter @stylist/api bench:search -- --docs 500000 --requests 3000 --concurrency 8 --drop
```

Rules:

- The judgments are the owner's to review: the relevance a shopper expects is a product decision.
  Change a judgment or add a query with a PR; record the new baseline in `docs/PROGRESS.md`.
- Raise `MIN_MEAN_NDCG` when ranking improves; never lower it without a PROGRESS note.
- Run the benchmark on staging sized like production, never against production.
- The corpus is synthetic on purpose: no seller or shopper data leaves the database.
