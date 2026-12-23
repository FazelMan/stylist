// Read-only audit of public pages on a deployed origin. No login, no form submission, no
// purchase. Run from apps/web: node ../../tools/replay/public-audit.cjs [origin]
// Reports HTTP status, console and page errors, third-party requests (CLAUDE.md rule 9),
// horizontal overflow, images without alt, unnamed controls, lang/dir.
const { chromium } = require(process.cwd() + '/node_modules/@playwright/test');
const origin = process.argv[2] || 'https://stylist.varzeshkar.com';
const paths = (
  process.env.PATHS || '/,/search?q=شلوار,/shops,/stylist,/trends,/login,/legal/privacy'
).split(',');
(async () => {
  const b = await chromium.launch(
    process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {},
  );
  const report = [];
  try {
    for (const viewport of [
      { width: 365, height: 800 },
      { width: 1366, height: 900 },
    ]) {
      for (const path of paths) {
        const page = await b.newPage({ viewport, serviceWorkers: 'block' });
        const errors = [];
        const external = new Set();
        const failed = [];
        page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 160)));
        page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 160)));
        page.on('request', (r) => {
          const u = new URL(r.url());
          if (!['data:', 'blob:'].includes(u.protocol) && u.origin !== origin)
            external.add(u.origin);
        });
        page.on('requestfailed', (r) => failed.push(r.url().slice(0, 120)));
        let status = 0;
        try {
          const res = await page.goto(origin + encodeURI(path), {
            waitUntil: 'networkidle',
            timeout: 30000,
          });
          status = res ? res.status() : 0;
        } catch (e) {
          errors.push('goto: ' + e.message.slice(0, 120));
        }
        const dom = await page
          .evaluate(() => {
            const name = (el) =>
              (
                el.getAttribute('aria-label') ||
                el.getAttribute('title') ||
                el.textContent ||
                ''
              ).trim() ||
              (el.querySelector('img[alt]:not([alt=""])') ? 'img' : '') ||
              (el.getAttribute('aria-labelledby') ? 'ref' : '');
            const visible = (el) =>
              !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
            return {
              overflow: document.documentElement.scrollWidth - innerWidth,
              lang: document.documentElement.lang,
              dir: document.documentElement.dir,
              title: document.title.slice(0, 60),
              imgNoAlt: [...document.images].filter((i) => visible(i) && !i.hasAttribute('alt'))
                .length,
              unnamed: [...document.querySelectorAll('button, a[href], [role=button]')]
                .filter((el) => visible(el) && !name(el))
                .map((el) => el.outerHTML.slice(0, 100)),
              inputsNoLabel: [
                ...document.querySelectorAll('input:not([type=hidden]), textarea, select'),
              ]
                .filter(
                  (el) =>
                    visible(el) &&
                    !el.labels?.length &&
                    !el.getAttribute('aria-label') &&
                    !el.getAttribute('aria-labelledby'),
                )
                .map((el) => el.outerHTML.slice(0, 100)),
            };
          })
          .catch((e) => ({ evalError: e.message.slice(0, 100) }));
        report.push({
          w: viewport.width,
          path,
          status,
          ...dom,
          errors,
          external: [...external],
          failed,
        });
        await page.close();
      }
    }
  } finally {
    await b.close();
  }
  console.log(JSON.stringify(report, null, 1));
})();
