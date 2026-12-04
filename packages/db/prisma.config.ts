import path from 'node:path';
import { config } from 'dotenv';
import { defineConfig } from 'prisma/config';

// The developer's .env lives at the repo root; values already in the environment (CI) win.
config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

export default defineConfig({
  schema: path.join('prisma', 'schema.prisma'),
  migrations: {
    path: path.join('prisma', 'migrations'),
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    // DATABASE_URL comes from the environment (root .env in development, CI env in CI).
    url: process.env.DATABASE_URL ?? '',
  },
});
