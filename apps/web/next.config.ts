import type { NextConfig } from 'next';

const apiUrl = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

const config: NextConfig = {
  // The browser talks only to this origin; Next proxies /v1/* to the API (same-origin cookies).
  async rewrites() {
    return [{ source: '/v1/:path*', destination: `${apiUrl}/v1/:path*` }];
  },
  poweredByHeader: false,
  transpilePackages: ['@stylist/ui'],
};

export default config;
