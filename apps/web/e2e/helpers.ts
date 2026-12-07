import {
  type APIRequestContext,
  type Locator,
  type Page,
  type Request,
  expect,
  test as base,
} from '@playwright/test';

export const API = 'http://localhost:4100';

export function randomPhone(): { local: string; e164: string } {
  const rest = String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
  return { local: `091${rest}`, e164: `+9891${rest}` };
}

export function toFa(s: string): string {
  return s.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)] ?? d);
}

/** Every request must stay on this machine (CLAUDE.md rule 9: no external CDN, font or script). */
function trackExternal(page: Page): string[] {
  const external: string[] = [];
  page.on('request', (req: Request) => {
    const { hostname, protocol } = new URL(req.url());
    if (protocol === 'data:' || protocol === 'blob:') return;
    if (!['localhost', '127.0.0.1'].includes(hostname)) external.push(req.url());
  });
  return external;
}

/** Every test fails if the page made a request to a non-local host. */
export const test = base.extend<{ externalRequests: string[] }>({
  externalRequests: [
    async ({ page }, use) => {
      const external = trackExternal(page);
      // M1.12 task 4: the page CSP must never block the app's own scripts, styles or media.
      const blocked: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error' && msg.text().includes('Content Security Policy')) {
          blocked.push(msg.text());
        }
      });
      await use(external);
      expect(external, 'requests to external hosts').toEqual([]);
      expect(blocked, 'blocked by the Content Security Policy').toEqual([]);
    },
    { auto: true },
  ],
});

export async function lastCode(page: Page, phone: string): Promise<string> {
  return lastCodeFor(page.request, phone);
}

export async function lastCodeFor(request: APIRequestContext, phone: string): Promise<string> {
  const res = await request.get(`${API}/v1/dev/sms-outbox`, { params: { phone } });
  expect(res.ok()).toBe(true);
  const body = (await res.json()) as { messages: { code: string }[] };
  const code = body.messages[0]?.code;
  if (!code) throw new Error('no code in outbox');
  return code;
}

/** Logs in through the real OTP screens. */
export async function login(page: Page, phone = randomPhone()): Promise<typeof phone> {
  await page.goto('/login');
  await page.getByLabel('شماره موبایل').fill(phone.local);
  await page.getByRole('button', { name: 'دریافت کد' }).click();
  await expect(page.getByLabel('کد تأیید')).toBeVisible();
  await page.getByLabel('کد تأیید').fill(await lastCode(page, phone.e164));
  await page.getByRole('button', { name: 'ورود', exact: true }).click();
  return phone;
}

/**
 * The page is no wider than the device. With mobile emulation the layout viewport (innerWidth)
 * grows with overflowing content, so the width is compared with the emulated viewport instead.
 */
export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const device = page.viewportSize()?.width ?? 0;
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width - device, 'page wider than the viewport').toBeLessThanOrEqual(0);
}

/**
 * Chooses an option of a `Select` (@stylist/ui): a native <select> for short lists, a searchable
 * combobox from SELECT_SEARCH_THRESHOLD options on. `v` is a value (or a label) as in selectOption.
 */
export async function choose(target: Locator, v: string | { label: string }): Promise<void> {
  if ((await target.evaluate((el) => el.tagName)) === 'SELECT') {
    await target.selectOption(v);
    return;
  }
  await target.click();
  const list = target
    .page()
    .locator(`[id="${(await target.getAttribute('aria-controls')) ?? ''}"]`);
  const option =
    typeof v === 'string'
      ? list
          .locator(`[role=option][data-value="${v}"]`)
          .or(list.getByRole('option', { name: v, exact: true }))
      : list.getByRole('option', { name: v.label, exact: true });
  await option.first().click();
  await expect(target).toHaveAttribute('aria-expanded', 'false');
}
