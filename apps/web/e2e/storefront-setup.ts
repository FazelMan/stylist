import { readFileSync } from 'node:fs';
import path from 'node:path';
import { type APIRequestContext, expect } from '@playwright/test';
import { API, lastCodeFor, randomPhone } from './helpers';

/* Seller setup through the API, shared by the storefront and Lighthouse specs (phase-1 M1.4). */

export const fixture = (name: string) =>
  readFileSync(path.join(import.meta.dirname, 'fixtures', name));
export const uniqueSlug = () =>
  `sf-${Date.now().toString(36)}-${String(Math.floor(Math.random() * 1e4))}`;

export interface Seller {
  phone: ReturnType<typeof randomPhone>;
  token: string;
  shopId: string;
  slug: string;
}

export async function call<T>(
  request: APIRequestContext,
  token: string,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH',
  url: string,
  data?: unknown,
): Promise<T> {
  const res = await request.fetch(`${API}${url}`, {
    method,
    headers: { authorization: `Bearer ${token}` },
    ...(data === undefined ? {} : { data }),
  });
  expect(res.ok(), `${method} ${url}: ${await res.text()}`).toBe(true);
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

export async function apiLogin(request: APIRequestContext, phone: ReturnType<typeof randomPhone>) {
  await request.post(`${API}/v1/auth/otp/request`, { data: { phone: phone.local } });
  const code = await lastCodeFor(request, phone.e164);
  const res = await request.post(`${API}/v1/auth/otp/verify`, {
    data: { phone: phone.local, code },
  });
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { accessToken: string }).accessToken;
}

/** Uploads one image as the browser does and waits for the worker to process it. */
async function uploadImage(
  request: APIRequestContext,
  s: Seller,
  productId: string,
  file: Buffer,
  colorName: string,
  contentType = 'image/jpeg',
): Promise<void> {
  const signed = await call<{
    mediaId: string;
    uploadUrl: string;
    headers: Record<string, string>;
  }>(request, s.token, 'POST', `/v1/shops/${s.shopId}/media/upload-url`, {
    contentType,
    bytes: file.length,
    productId,
  });
  const put = await fetch(signed.uploadUrl, {
    method: 'PUT',
    headers: signed.headers,
    body: new Uint8Array(file),
  });
  expect(put.status).toBe(200);
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/media/${signed.mediaId}/complete`);
  await expect
    .poll(
      async () =>
        (
          await call<{ status: string }>(
            request,
            s.token,
            'GET',
            `/v1/shops/${s.shopId}/media/${signed.mediaId}`,
          )
        ).status,
      { timeout: 60_000 },
    )
    .toBe('APPROVED');
  await call(request, s.token, 'PATCH', `/v1/shops/${s.shopId}/media/${signed.mediaId}`, {
    colorName,
  });
}

export async function activeProduct(
  request: APIRequestContext,
  s: Seller,
  body: {
    title: string;
    categoryId: string;
    description?: string;
    modelHeightCm?: number;
    gender?: 'FEMALE' | 'MALE' | 'UNISEX';
  },
  variants: { colorName: string; size: string; priceRial: string; compareAtRial?: string }[],
  measurements: { size: string; key: string; valueCm: number }[] = [],
  /** Own PNG images instead of the JPEG fixtures (visual search, M2.2). */
  pngImages?: Buffer[],
  /** Own JPEG images (M2.5: the studio needs at least 1024 px). */
  jpegImages?: Buffer[],
): Promise<string> {
  const p = await call<{ id: string }>(request, s.token, 'POST', `/v1/shops/${s.shopId}/products`, {
    gender: 'FEMALE',
    modelWearsSize: 'M',
    ...body,
  });
  await call(request, s.token, 'PUT', `/v1/shops/${s.shopId}/products/${p.id}/variants`, {
    variants,
  });
  if (measurements.length > 0) {
    await call(request, s.token, 'PUT', `/v1/shops/${s.shopId}/products/${p.id}/measurements`, {
      measured: true,
      values: measurements,
    });
  }
  const colors = [...new Set(variants.map((v) => v.colorName))];
  const files = pngImages ??
    jpegImages ?? [fixture('garment-blue.jpg'), fixture('garment-black.jpg')];
  for (const [i, color] of colors.entries()) {
    const file = files[i % files.length];
    if (!file) throw new Error('unreachable');
    await uploadImage(request, s, p.id, file, color, pngImages ? 'image/png' : 'image/jpeg');
  }
  await call(request, s.token, 'PATCH', `/v1/shops/${s.shopId}/products/${p.id}`, {
    status: 'ACTIVE',
  });
  return p.id;
}

export async function seller(request: APIRequestContext): Promise<Seller> {
  const phone = randomPhone();
  const token = await apiLogin(request, phone);
  const slug = uniqueSlug();
  const shop = await call<{ id: string }>(request, token, 'POST', '/v1/shops', {
    name: 'مزون رز',
    slug,
  });
  await call(request, token, 'PATCH', `/v1/shops/${shop.id}`, {
    bio: 'مانتو و دامن دوخت تهران',
    city: 'تهران',
  });
  await call(request, token, 'PUT', `/v1/shops/${shop.id}/channels`, {
    channels: [
      { type: 'WHATSAPP', value: '09121234567' },
      { type: 'TELEGRAM', value: 'maison_rose' },
      { type: 'BALE', value: 'maison_rose' },
    ],
  });
  return { phone, token, shopId: shop.id, slug };
}
