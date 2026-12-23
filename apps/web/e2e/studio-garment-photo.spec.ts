import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect } from '@playwright/test';
import { allowFeatures } from './console';
import { expectNoHorizontalScroll, login, test } from './helpers';
import { png } from './png';
import { seller } from './storefront-setup';

/*
 * ADR 0085: the garment photo of «پوشاندن لباس روی مدل» straight from the seller's computer, of any
 * size. The trace recorder is off: it fetches the preview's `blob:` address itself, which the
 * page's Content Security Policy blocks, and the `test` fixture fails on every blocked request.
 */
test.use({ trace: 'off' });

const BIG = readFileSync(path.join(import.meta.dirname, 'fixtures', 'garment-1200x1600.jpg'));

/** A red block on white, of any size. */
const encodePng = (w: number, h: number) =>
  png(w, h, (x, y) =>
    x > w / 4 && x < (3 * w) / 4 && y > h / 4 && y < (3 * h) / 4 ? [176, 44, 52] : [255, 255, 255],
  );

/** A plain 24-bit BMP: the browser opens it, the API does not take it. */
function bmp(w: number, h: number): Buffer {
  const row = Math.ceil((w * 3) / 4) * 4;
  const out = Buffer.alloc(54 + row * h, 0x90);
  out.fill(0, 0, 54);
  out.write('BM', 0, 'ascii');
  out.writeUInt32LE(out.length, 2);
  out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(w, 18);
  out.writeInt32LE(h, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(24, 28);
  out.writeUInt32LE(row * h, 34);
  return out;
}

test('studio: give the garment photo by drag and drop or from the computer', async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const s = await seller(request);
  await allowFeatures(request, s, 'studio.dress');
  await login(page, s.phone);
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto('/dashboard/studio');
  const box = page.getByTestId('studio-garment-drop');
  await expect(box).toHaveAttribute('data-state', 'empty');

  // Neither a photo nor a product: the form says what is missing, without asking the API.
  await page.getByTestId('studio-check').click();
  await expect(page.getByText('عکس لباس را بدهید یا یک محصول انتخاب کنید.')).toBeVisible();

  const drop = async (target: string, name: string, type: string, bytes: Buffer) => {
    const files = await page.evaluateHandle(
      ([b64, fileName, mime]) => {
        const dt = new DataTransfer();
        const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        dt.items.add(new File([raw], fileName, { type: mime }));
        return dt;
      },
      [bytes.toString('base64'), name, type] as const,
    );
    await page.dispatchEvent(target, 'dragover', { dataTransfer: files });
    await page.dispatchEvent(target, 'drop', { dataTransfer: files });
  };
  const zone = '[data-testid="studio-garment-drop"] label';

  // A file that is no image is refused in place and never uploaded.
  await drop(zone, 'notes.pdf', 'application/pdf', Buffer.from('%PDF-1.4'));
  await expect(box).toHaveAttribute('data-state', 'error');
  await page.getByTestId('studio-garment-remove').click();
  await expect(box).toHaveAttribute('data-state', 'empty');

  // A file dropped beside the box leaves the page where it is.
  await drop('h1', 'garment.jpg', 'image/jpeg', BIG);
  await expect(page).toHaveURL(/\/dashboard\/studio$/);
  await expect(box).toHaveAttribute('data-state', 'empty');

  await drop(zone, 'garment.jpg', 'image/jpeg', BIG);
  await expect(box).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  await expect(box.locator('img')).toBeVisible();
  await expectNoHorizontalScroll(page);

  // Replaced by a file from the computer; then a job without any product.
  await page.getByTestId('studio-garment-file').setInputFiles({
    name: 'second.jpg',
    mimeType: 'image/jpeg',
    buffer: BIG,
  });
  await expect(box).toContainText('second.jpg');
  await expect(box).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  await page.getByTestId('studio-check').click();
  await expect(page.getByTestId('studio-precheck')).toContainText('۷');
  await expect(page.getByTestId('studio-precheck').locator('.text-red-700')).toHaveCount(0);

  // Any size, shape and format (ADR 0085): never refused, and a job can be made of it.
  const odd: [string, string, Buffer][] = [
    ['strip.png', 'image/png', encodePng(900, 24)],
    ['drawing.bmp', 'image/bmp', bmp(50, 70)],
    ['wrong-name.jpg', 'image/jpeg', encodePng(300, 300)],
    ['tiny.png', 'image/png', encodePng(40, 60)],
  ];
  for (const [name, type, bytes] of odd) {
    await drop(zone, name, type, bytes);
    await expect(box).toContainText(name);
    await expect(box).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  }
  await page.getByTestId('studio-check').click();
  await expect(page.getByTestId('studio-precheck')).toContainText('وضوح تصویر کم است');
  await expect(page.getByTestId('studio-create')).toBeEnabled();
  await page.getByTestId('studio-create').click();
  const job = page.getByTestId('studio-job').first();
  await expect(job.getByTestId('studio-output')).toBeVisible({ timeout: 90_000 });
});
