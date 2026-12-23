import { expect } from '@playwright/test';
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

test('a shopper says a search, sees what was heard and gives feedback', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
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

  await page.goto('/');
  const mic = page.getByTestId('voice-search');
  await mic.click();
  await expect(page.getByTestId('voice-status')).toContainText('بلافاصله پاک می‌شود');
  await expectNoHorizontalScroll(page);
  await expect(mic).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(1_500); // the shopper speaks
  await mic.click();

  await expect(page).toHaveURL(/\/search\?.*voice=fa/, { timeout: 20_000 });
  await expect(page.getByTestId('discovery-q')).toHaveValue('مانتو');
  const heard = page.getByTestId('voice-heard');
  await expect(heard).toContainText('این را شنیدیم: «مانتو»');
  await expectNoHorizontalScroll(page);
  await heard.getByRole('button', { name: 'نه' }).click();
  await heard.getByRole('button', { name: 'کلمه‌ها را اشتباه شنید' }).click();
  await expect(heard).toContainText('ممنون از بازخوردتان.');
});
