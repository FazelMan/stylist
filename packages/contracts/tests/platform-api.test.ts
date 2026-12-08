// M3.5 (ADR 0033): the /v2 contract, its OpenAPI document and usage-based billing.
import { describe, expect, it } from 'vitest';
import {
  API_PRODUCTS,
  V2_PRODUCT_OF,
  buildOpenApi,
  createApiKeyBody,
  platformApiEndpoints,
  usageAmountRial,
  v2SearchQuery,
  v2SizeBody,
  v2StylistBody,
  v2TryonPhotoBody,
} from '../src';

describe('/v2 OpenAPI', () => {
  const doc = buildOpenApi('https://api.example.ir') as {
    openapi: string;
    info: { version: string };
    paths: Record<string, Record<string, { operationId: string; requestBody?: unknown }>>;
  };

  it('every endpoint is in the document once, with its body schema', () => {
    const ops = Object.values(doc.paths).flatMap((p) => Object.values(p).map((o) => o.operationId));
    expect(ops.sort()).toEqual(Object.keys(platformApiEndpoints).sort());
    expect(doc.openapi).toBe('3.0.3');
    expect(doc.paths['/v2/tryon/jobs/{jobId}']?.post?.requestBody).toBeDefined();
    expect(doc.paths['/v2/me']?.get?.requestBody).toBeUndefined();
    expect(JSON.stringify(doc)).toContain('endUserRef');
  });

  it('every endpoint meters as one product', () => {
    for (const name of Object.keys(platformApiEndpoints)) {
      expect(API_PRODUCTS).toContain(V2_PRODUCT_OF[name as keyof typeof V2_PRODUCT_OF]);
    }
  });
});

describe('/v2 bodies', () => {
  it('a try-on photo needs the end user’s consent and a safe ref', () => {
    const ok = { endUserRef: 'user-42', contentType: 'image/jpeg', bytes: 1000, consent: true };
    expect(v2TryonPhotoBody.safeParse(ok).success).toBe(true);
    expect(v2TryonPhotoBody.safeParse({ ...ok, consent: false }).success).toBe(false);
    expect(v2TryonPhotoBody.safeParse({ ...ok, endUserRef: '۰۹۱۲ ۱۲۳' }).success).toBe(false);
  });

  it('size advice takes a body profile; keys default to LIVE', () => {
    expect(v2SizeBody.safeParse({ productId: 'p', profile: { chestCm: 94 } }).success).toBe(true);
    expect(createApiKeyBody.parse({ name: 'سایت', scopes: ['size:read'] }).mode).toBe('LIVE');
  });
});

describe('usage amount (rial, BigInt)', () => {
  it('rounds up to a whole rial and never charges nothing or a free product', () => {
    expect(usageAmountRial(0, 200_000n)).toBe(0n);
    expect(usageAmountRial(1, 200_000n)).toBe(200n);
    expect(usageAmountRial(3, 333n)).toBe(1n);
    expect(usageAmountRial(1500, 100_000n)).toBe(150_000n);
    expect(usageAmountRial(10, 0n)).toBe(0n);
  });
});

describe('M3.5 OpenAPI details (spec review)', () => {
  it('documents query strings, the Idempotency-Key header and the scope of each operation', () => {
    const doc = buildOpenApi('https://api.example.ir') as {
      paths: Record<string, Record<string, Record<string, unknown>>>;
    };
    const search = doc.paths['/v2/search']?.get as {
      parameters: { name: string; in: string }[];
      'x-required-scope': string;
    };
    expect(search['x-required-scope']).toBe('search:read');
    expect(search.parameters.filter((p) => p.in === 'query').map((p) => p.name)).toEqual(
      expect.arrayContaining(['q', 'scope']),
    );
    const create = doc.paths['/v2/tryon/jobs']?.post as {
      parameters: { name: string; in: string; required: boolean }[];
    };
    expect(create.parameters).toContainEqual(
      expect.objectContaining({ name: 'Idempotency-Key', in: 'header', required: true }),
    );
    const usage = doc.paths['/v2/usage']?.get as {
      parameters: { name: string; required: boolean }[];
    };
    expect(
      usage.parameters
        .filter((p) => p.required)
        .map((p) => p.name)
        .sort(),
    ).toEqual(['from', 'to']);
  });

  it('search and stylist default to the key’s own shop', () => {
    expect(v2SearchQuery.parse({}).scope).toBe('SHOP');
    expect(v2StylistBody.parse({}).scope).toBe('SHOP');
    expect(v2SearchQuery.parse({ scope: 'ALL' }).scope).toBe('ALL');
  });
});
