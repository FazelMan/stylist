import { defineConfig } from 'vitest/config';

// Critical tests (docs/05 §2): never skipped, real Postgres via Testcontainers.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    globalSetup: ['./global-setup.ts'],
    testTimeout: 60_000,
    hookTimeout: 180_000,
    fileParallelism: false,
  },
});
