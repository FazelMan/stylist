import { type APIRequestContext, expect } from '@playwright/test';
import { allowFeatures, runCli } from './console';
import { API, expectNoHorizontalScroll, test } from './helpers';
import { seller } from './storefront-setup';

// ADR 0086: search by voice. Chromium's fake microphone beeps and the worker's FakeRecognizer
// hears «مانتو» in any sound. Runs on mobile (375px) and desktop.

test.use({
  permissions: ['microphone'],
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    ...(process.env.PW_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PW_CHROMIUM_EXECUTABLE }
      : {}),
  },
});

async function voiceOn(request: APIRequestContext) {
  // The switch is global only; `allowFeatures` also makes this account a SUPER_ADMIN.
  const s = await seller(request);
  await allowFeatures(request, s, 'studio.dress');
  runCli(
    [
      ...['features:switch', '--feature', 'voiceSearch', '--on'],
      ...['--reason', 'E2E', '--phone', s.phone.local],
    ],
    { FEATURE_ADMIN_PHONES_SHA256: '' },
  );
  await expect
    .poll(
      async () => {
        const res = await request.get(`${API}/v1/public/voice-search`);
        return ((await res.json()) as { available: boolean }).available;
      },
      { timeout: 90_000 }, // settings are cached for a minute
    )
    .toBe(true);
}

test('speech is typed as it is said, and only the search button searches', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  await voiceOn(request);
  await page.goto('/');
  const mic = page.getByTestId('voice-search');
  const field = page.getByTestId('discovery-q');
  const status = page.getByTestId('voice-status');
  const submit = page.getByRole('button', { name: 'جستجو', exact: true });

  await mic.click();
  await expect(status).toContainText('بلافاصله پاک می‌شود');
  await expectNoHorizontalScroll(page);
  // The words come while the microphone is still on.
  await expect(field).toHaveValue('مانتو');
  await expect(mic).toHaveAttribute('aria-pressed', 'true');

  // The end of the recording does not search.
  await mic.click();
  await expect(status).toContainText('دکمهٔ جستجو را بزنید');
  await expectNoHorizontalScroll(page);
  await page.waitForTimeout(1_000);
  await expect(page).toHaveURL(/\/$/);

  await field.fill('مانتو کتان');
  await submit.click();
  await expect(page).toHaveURL(/\/search\?.*voice=fa/);
  await expect(field).toHaveValue('مانتو کتان');
  const heard = page.getByTestId('voice-heard');
  await expectNoHorizontalScroll(page);
  await heard.getByRole('button', { name: 'نه' }).click();
  await heard.getByRole('button', { name: 'کلمه‌ها را اشتباه شنید' }).click();
  await expect(heard).toContainText('ممنون از بازخوردتان.');

  // Typing takes over from the microphone; a text without speech is an ordinary search.
  await mic.click();
  await expect(mic).toHaveAttribute('aria-pressed', 'true');
  await field.fill('');
  await field.fill('شلوار');
  await expect(mic).toHaveAttribute('aria-pressed', 'false');
  await page.waitForTimeout(1_000);
  await expect(field).toHaveValue('شلوار');
  await submit.click();
  await expect(page).toHaveURL(/\/search\?q=[^&]*$/);

  // The search button during speech ends the recording and searches for what was said.
  await mic.click();
  await expect(mic).toHaveAttribute('aria-pressed', 'true');
  await expect(field).toHaveValue('مانتو');
  await submit.click();
  await expect(page).toHaveURL(/\/search\?.*voice=fa/);
  await expect(field).toHaveValue('مانتو');
});
