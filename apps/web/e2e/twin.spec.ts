import { expect } from '@playwright/test';
import { createPrismaClient } from '@stylist/db';
import { expectNoHorizontalScroll, login, test } from './helpers';
import { activeProduct, seller } from './storefront-setup';

/* M4.3 (ADR 0038): an Enterprise brand uploads a CLO twin of a manteau (GLB + CAD sizes). CAD
   values fill the empty cells; the seller's own measured length stays; an unknown size is
   reported. */

/** A GLB whose mesh spans 0.6 × 1.05 × 0.25 m (a long manteau), as CLO exports it. */
function manteauGlb(): Buffer {
  let text = JSON.stringify({
    asset: { version: '2.0', generator: 'CLO3D 2025.1' },
    meshes: [{ name: 'Manteau', primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ count: 8, type: 'VEC3', min: [-0.3, 0, -0.125], max: [0.3, 1.05, 0.125] }],
  });
  while (text.length % 4 !== 0) text += ' ';
  const json = Buffer.from(text, 'utf8');
  const out = Buffer.alloc(20 + json.byteLength);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(out.byteLength, 8);
  out.writeUInt32LE(json.byteLength, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  json.copy(out, 20);
  return out;
}

test('twin: an Enterprise brand imports CAD sizes without losing its own values', async ({
  page,
  request,
}) => {
  const s = await seller(request);
  const id = await activeProduct(
    request,
    s,
    { title: 'مانتو کتان بلند', categoryId: 'outer.manteau' },
    [
      { colorName: 'مشکی', size: 'M', priceRial: '28900000' },
      { colorName: 'مشکی', size: 'L', priceRial: '28900000' },
    ],
    [{ size: 'M', key: 'length', valueCm: 104 }],
  );
  const db = createPrismaClient(process.env.DATABASE_URL ?? '');
  await db.shop.update({ where: { id: s.shopId }, data: { slaTier: 'PREMIUM' } });
  await db.$disconnect();

  await login(page, s.phone);
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  await page.goto(`/dashboard/products/${id}?tab=measurements`);
  const panel = page.getByTestId('twin-panel');
  await expect(panel).toContainText('دوقلوی دیجیتال لباس');
  await page.getByTestId('twin-glb').setInputFiles({
    name: 'manteau.glb',
    mimeType: 'model/gltf-binary',
    buffer: manteauGlb(),
  });
  await page.getByTestId('twin-json').setInputFiles({
    name: 'manteau-sizes.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        tool: 'CLO',
        unit: 'mm',
        sizes: {
          M: { length: 1050, chest_flat: 520 },
          L: { length: 1070, chest_flat: 550 },
          XL: { length: 1090 },
        },
      }),
    ),
  });
  await page.getByRole('button', { name: 'بارگذاری دوقلو' }).click();
  await expect(page.getByText('دوقلوی دیجیتال ثبت شد.')).toBeVisible();
  await expect(page.getByTestId('twin-counts')).toContainText('۳ اندازه از CAD ثبت شد');
  await expect(page.getByTestId('twin-counts')).toContainText('۱ اندازه');
  await expect(page.getByTestId('twin-rejected')).toContainText('XL');
  await expect(panel).toContainText('۶۰ × ۱۰۵ × ۲۵');
  await expectNoHorizontalScroll(page);
});
