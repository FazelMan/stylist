import path from 'node:path';
import type { NextConfig } from 'next';

const apiUrl = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

const config: NextConfig = {
  // The browser talks only to this origin; Next proxies /v1/* to the API (same-origin cookies).
  async rewrites() {
    return [{ source: '/v1/:path*', destination: `${apiUrl}/v1/:path*` }];
  },
  poweredByHeader: false,
  // Production image (deploy/node.Dockerfile, target web): a self-contained server traced from the repo root.
  ...(process.env.NEXT_OUTPUT === 'standalone'
    ? { output: 'standalone' as const, outputFileTracingRoot: path.resolve(process.cwd(), '../..') }
    : {}),
  transpilePackages: ['@stylist/ui'],
};

export default config;
