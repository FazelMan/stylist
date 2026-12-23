# Load tests (M1.12 task 1)

k6 is not part of the repository's toolchain. Install it on the machine that runs the test
(https://grafana.com/docs/k6/latest/set-up/install-k6/), and run against a **staging** stack sized
like the planned production server. Never point these scripts at production.

| Script                            | What                                                                                                                                                 | Pass                                                          |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `storefront.js`                   | 200 concurrent shoppers: shop page, product list API, product page, try-on availability                                                              | errors < 1%, page p95 < 1.5 s, API p95 < 500 ms               |
| `ai-jobs.js`                      | 50 concurrent studio DRESS jobs, worker with `FAKE_PROVIDER=true`                                                                                    | creation p95 < 1 s, every job final within 10 min, no failure |
| Search, 500,000 documents (M2.1)  | `apps/api/tests/search-eval/bench.ts` (`pnpm --filter @stylist/api bench:search`), its own index, the 100 judged queries with the API's exact bodies | P95 < 400 ms                                                  |
| WooCommerce sync of 5000 products | `apps/api/tests/integration/woocommerce.test.ts`, describe «5000 products», against a fake store (also part of the integration suite)                | under 30 min (M1.10 acceptance)                               |

Watch Grafana «سلامت سیستم» (CPU, queue depth, P95, disk) during the runs. Record the results and
the chosen server size in `docs/PROGRESS.md` (M1.12 report, «اندازه سرور»).
