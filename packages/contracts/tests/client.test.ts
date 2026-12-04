import { describe, expect, it, vi } from 'vitest';
import {
  buildPath,
  createApiClient,
  putChannelsBody,
  shopEndpoints,
  updateShopBody,
} from '../src/index';

describe('buildPath', () => {
  it('fills path parameters and the query string', () => {
    expect(buildPath('/v1/shops/:shopId/members/:userId', { shopId: 's1', userId: 'u 2' })).toBe(
      '/v1/shops/s1/members/u%202',
    );
    expect(buildPath('/v1/shops/slug-availability', {}, { slug: 'my-shop' })).toBe(
      '/v1/shops/slug-availability?slug=my-shop',
    );
  });

  it('throws when a parameter is missing', () => {
    expect(() => buildPath('/v1/shops/:shopId')).toThrow(/shopId/);
  });
});

describe('client with path parameters and headers', () => {
  it('sends params, query and extra headers', async () => {
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response(JSON.stringify({ members: [] }))),
    );
    const client = createApiClient({ baseUrl: 'http://x', fetch: fetchMock });
    await client.call(shopEndpoints.members, undefined, {
      params: { shopId: 'abc' },
      headers: { 'idempotency-key': 'k1' },
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://x/v1/shops/abc/members');
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({ 'idempotency-key': 'k1' });
  });
});

describe('shop schemas', () => {
  it('normalizes channel values and keeps the order', () => {
    const body = putChannelsBody.parse({
      channels: [
        { type: 'WHATSAPP', value: '۰۹۱۲۱۲۳۴۵۶۷' },
        { type: 'TELEGRAM', value: '@my_shop', enabled: false },
      ],
    });
    expect(body.channels).toEqual([
      { type: 'WHATSAPP', value: '989121234567', enabled: true },
      { type: 'TELEGRAM', value: 'my_shop', enabled: false },
    ]);
  });

  it('rejects an invalid value with CHANNEL_VALUE_INVALID at its index', () => {
    const res = putChannelsBody.safeParse({ channels: [{ type: 'TELEGRAM', value: 'ab' }] });
    expect(res.success).toBe(false);
    expect(res.error?.issues[0]).toMatchObject({
      message: 'CHANNEL_VALUE_INVALID',
      path: ['channels', 0, 'value'],
    });
  });

  it('rejects duplicates (same number written two ways) and more than 10 channels', () => {
    const dup = putChannelsBody.safeParse({
      channels: [
        { type: 'WHATSAPP', value: '09121234567' },
        { type: 'WHATSAPP', value: '+989121234567' },
      ],
    });
    expect(dup.error?.issues[0]?.message).toBe('CHANNEL_DUPLICATE');
    const many = putChannelsBody.safeParse({
      channels: Array.from({ length: 11 }, (_, i) => ({
        type: 'INSTAGRAM',
        value: `shop${i}`,
      })),
    });
    expect(many.error?.issues[0]?.message).toBe('CHANNEL_LIMIT');
  });

  it('validates the brand color and lower-cases the slug', () => {
    expect(updateShopBody.parse({ brandColor: '#a1b2c3', slug: 'My-Shop' })).toEqual({
      brandColor: '#A1B2C3',
      slug: 'my-shop',
    });
    expect(updateShopBody.safeParse({ brandColor: 'red' }).success).toBe(false);
    expect(updateShopBody.safeParse({ slug: 'admin' }).error?.issues[0]?.message).toBe(
      'SHOP_SLUG_RESERVED',
    );
  });
});
