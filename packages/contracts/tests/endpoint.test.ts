import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  defineEndpoint,
  emptyResponse,
  noBody,
  type RequestOf,
  type ResponseOf,
} from '../src/endpoint';

describe('defineEndpoint', () => {
  const ep = defineEndpoint({
    method: 'POST',
    path: '/v1/things',
    request: z.object({ name: z.string().min(1) }),
    response: z.object({ id: z.string() }),
    auth: true,
  });

  it('keeps method, path, auth and both schemas', () => {
    expect(ep).toMatchObject({ method: 'POST', path: '/v1/things', auth: true });
    expect(ep.request.safeParse({ name: '' }).success).toBe(false);
    expect(ep.response.parse({ id: 'a' })).toEqual({ id: 'a' });
  });

  it('infers request and response types', () => {
    const req: RequestOf<typeof ep> = { name: 'x' };
    const res: ResponseOf<typeof ep> = { id: 'y' };
    expect([req.name, res.id]).toEqual(['x', 'y']);
  });

  it('noBody and emptyResponse accept only undefined', () => {
    expect(noBody.safeParse(undefined).success).toBe(true);
    expect(noBody.safeParse({}).success).toBe(false);
    expect(emptyResponse.safeParse(undefined).success).toBe(true);
  });
});
