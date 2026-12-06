// Shared setup for the photoshoot critical tests: a shop with a product ready for the shoot and a
// locked identity pack, through the real API; images are put straight into MinIO and Media.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { TestApi } from '@stylist/api/testing';
import type { PrismaClient } from '@stylist/db';
import { expect, inject } from 'vitest';
import { S3_PASSWORD, S3_USER } from '../../global-setup.js';

const PHOTO = readFileSync(
  path.resolve(import.meta.dirname, '../../../../apps/api/tests/fixtures/garment-1200x1600.jpg'),
);

const s3 = () =>
  new S3Client({
    endpoint: inject('s3Endpoint'),
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: { accessKeyId: S3_USER, secretAccessKey: S3_PASSWORD },
  });

export function readPrivate(key: string): Promise<Buffer> {
  return readBucket('shop-private', key);
}

export async function readBucket(bucket: string, key: string): Promise<Buffer> {
  const client = s3();
  try {
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    return Buffer.from(
      await (res.Body as { transformToByteArray(): Promise<Uint8Array> }).transformToByteArray(),
    );
  } finally {
    client.destroy();
  }
}

export interface ShootShop {
  call: (
    method: string,
    url: string,
    body?: unknown,
    headers?: Record<string, string>,
  ) => Promise<{ status: number; json: unknown }>;
  shopId: string;
  productId: string;
  packId: string;
}

export async function shootShop(
  api: TestApi,
  db: PrismaClient,
  phone: string,
  slug: string,
): Promise<ShootShop> {
  const { token } = await api.login(phone);
  const call: ShootShop['call'] = async (method, url, body, headers = {}) => {
    const res = await fetch(`${api.baseUrl}${url}`, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, json: text ? (JSON.parse(text) as unknown) : null };
  };
  const shop = await call('POST', '/v1/shops', { name: `فروشگاه ${slug}`, slug });
  expect(shop.status).toBe(201);
  const shopId = (shop.json as { id: string }).id;
  await api.fund({ shopId }, 300);

  let n = 0;
  const image = async (productId: string | null) => {
    const storageKey = `shops/${shopId}/media/${slug}-${String(++n)}.jpg`;
    const client = s3();
    await client.send(
      new PutObjectCommand({
        Bucket: 'shop-private',
        Key: storageKey,
        Body: PHOTO,
        ContentType: 'image/jpeg',
      }),
    );
    client.destroy();
    const media = await db.media.create({
      data: {
        shopId,
        productId,
        kind: 'ORIGINAL',
        status: 'APPROVED',
        storageKey,
        width: 1200,
        height: 1600,
        bytes: PHOTO.length,
        sha256: `${slug}${String(n)}`.padEnd(64, '0'),
      },
    });
    return media.id;
  };

  await db.category.upsert({
    where: { id: 'crit.photoshoot.top' },
    update: {},
    create: {
      id: 'crit.photoshoot.top',
      nameFa: 'بالاتنه آزمایشی',
      garmentKind: 'TOP',
      consumerTryOnAllowed: true,
      measurementKeys: ['length', 'chest_flat', 'shoulder', 'sleeve_length'],
    },
  });
  const product = await call('POST', `/v1/shops/${shopId}/products`, {
    title: 'پیراهن بحرانی',
    categoryId: 'crit.photoshoot.top',
    gender: 'FEMALE',
  });
  expect(product.status).toBe(201);
  const productId = (product.json as { id: string }).id;
  const base = `/v1/shops/${shopId}/products/${productId}`;
  const variants = await call('PUT', `${base}/variants`, {
    variants: [
      { colorName: 'قرمز', colorHex: '#B02C34', size: 'M', priceRial: '12500000', sku: 'CRIT-M' },
    ],
  });
  expect(variants.status).toBe(200);
  const front = await image(productId);
  expect(
    (await call('POST', `${base}/garment-photos`, { role: 'FRONT', mediaId: front })).status,
  ).toBe(200);
  const spec = await call('PUT', `${base}/photoshoot-spec`, {
    knitType: 'PLAIN',
    thickness: 'MEDIUM',
    modelWearsSize: 'M',
  });
  expect(spec.status).toBe(200);

  // A consented real-model pack: no AI job needed to get a lockable pack.
  const photos: string[] = [];
  for (let i = 0; i < 6; i++) photos.push(await image(null));
  const consent = await image(null);
  const pack = await call('POST', `/v1/shops/${shopId}/identity-packs`, {
    kind: 'UPLOADED_CONSENTED',
    name: 'مدل رضایت‌داده',
    gender: 'FEMALE',
    heightCm: 168,
    mediaIds: photos,
    consentMediaId: consent,
    consentExpiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString(),
  });
  expect(pack.status).toBe(201);
  const packId = (pack.json as { id: string }).id;
  const locked = await call('PATCH', `/v1/shops/${shopId}/identity-packs/${packId}`, {
    lock: true,
  });
  expect(locked.status).toBe(200);
  return { call, shopId, productId, packId };
}
