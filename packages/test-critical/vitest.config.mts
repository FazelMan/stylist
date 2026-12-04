import { defineConfig } from 'vitest/config';

// Critical tests (docs/05 §2): never skipped, real Postgres and Redis via Testcontainers.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    globalSetup: ['./global-setup.ts'],
    testTimeout: 60_000,
    hookTimeout: 180_000,
    fileParallelism: false,
    // The API is loaded from its compiled CommonJS build (Nest needs decorator metadata).
    server: { deps: { external: [/apps\/api\/dist\//] } },
  },
});
