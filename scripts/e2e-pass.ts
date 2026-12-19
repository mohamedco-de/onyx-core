import { chromium, type Page } from 'playwright-core';

const BASE = process.env.BASE ?? 'http://localhost:4020';
const GUILD = '1180000000000000001';
const results: string[] = [];

const PAGES: Array<[string, string]> = [
  ['picker', '/app'],
  ['overview', `/app/${GUILD}`],
  ['modules', `/app/${GUILD}/modules`],
  ['automod', `/app/${GUILD}/automod`],
  ['cases', `/app/${GUILD}/cases`],
  ['whitelist', `/app/${GUILD}/whitelist`],
  ['lab', `/app/${GUILD}/lab`],
  ['settings', `/app/${GUILD}/settings`],
  ['admin', '/admin'],
  ['welcome', `/app/${GUILD}/welcome`],
];

async function settle(page: Page, ms = 320): Promise<void> {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(ms);
}

async function run(): Promise<void> {
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  for (const lang of ['ar', 'en'] as const) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: lang });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.goto(`${BASE}/language/${lang}?next=/app&guild=${GUILD}`, { waitUntil: 'domcontentloaded' });
    await settle(page, 300);

    for (const [name, url] of PAGES) {
      errors.length = 0;
      const response = await page.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      const status = response?.status() ?? 0;
      const h1 = (await page.locator('h1').first().textContent().catch(() => '')) ?? '';
      const dir = await page.getAttribute('html', 'dir');
      const buttons = await page.locator('button:visible, a.btn:visible, select:visible').count();
      results.push(`${lang} ${name}: status=${status} dir=${dir} h1="${h1.trim()}" controls=${buttons} jsErrors=${errors.length}${errors.length ? ' -> ' + errors[0].slice(0, 80) : ''}`);
    }

    // ---- mutation with reload-verified persistence -----------------------
    await page.goto(`${BASE}/app/${GUILD}/modules`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const sw = page.locator('.switch[data-module]').first();
    const moduleKey = await sw.getAttribute('data-module').catch(() => null);
    const before = await sw.getAttribute('aria-checked').catch(() => null);
    if (moduleKey) {
      await sw.click();
      await settle(page, 600);
      const after = await sw.getAttribute('aria-checked').catch(() => null);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await settle(page, 600);
      const persisted = await page.locator(`.switch[data-module="${moduleKey}"]`).getAttribute('aria-checked').catch(() => null);
      results.push(`${lang} modules: toggle ${moduleKey} ${before} -> ${after}, after reload ${persisted} (${persisted === after ? 'PERSISTED' : 'LOST'})`);
      if (persisted !== before) {
        await page.locator(`.switch[data-module="${moduleKey}"]`).click();
        await settle(page, 700);
        results.push(`${lang} modules: restored ${moduleKey} to ${before}`);
      }
    } else {
      results.push(`${lang} modules: no switch found`);
    }

    // ---- settings save + read back --------------------------------------
    await page.goto(`${BASE}/app/${GUILD}/settings`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const sel = page.locator('#setPunishment');
    if (await sel.count()) {
      const original = await sel.inputValue();
      const next = original === 'ban' ? 'timeout' : 'ban';
      await sel.selectOption(next);
      await page.locator('#setSave').click();
      await settle(page, 600);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await settle(page, 600);
      const saved = await page.locator('#setPunishment').inputValue();
      results.push(`${lang} settings: punishment ${original} -> ${saved} (${saved === next ? 'SAVED' : 'NOT SAVED'})`);
      if (saved !== original) {
        await page.locator('#setPunishment').selectOption(original);
        await page.locator('#setSave').click();
        await settle(page, 700);
      }
    }

    // ---- cases: filter + open drawer ------------------------------------
    await page.goto(`${BASE}/app/${GUILD}/cases`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const row = page.locator('[data-open-case]').first();
    if (await row.count()) {
      await row.click();
      await settle(page, 700);
      const drawerOpen = await page.locator('.drawer.open').count();
      const title = (await page.locator('#caseTitle').textContent().catch(() => '')) ?? '';
      results.push(`${lang} cases: open drawer -> open=${drawerOpen > 0} title="${title.trim().slice(0, 40)}"`);
      await page.keyboard.press('Escape');
      await settle(page, 400);
    }
    await page.goto(`${BASE}/app/${GUILD}/cases?module=automod&status=open`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const filtered = await page.locator('[data-open-case]').count();
    results.push(`${lang} cases: filter automod+open -> ${filtered} rows`);

    // ---- dry run --------------------------------------------------------
    await page.goto(`${BASE}/app/${GUILD}/lab`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const runBtn = page.locator('[data-run-scenario]').first();
    if (await runBtn.count()) {
      await runBtn.click();
      await settle(page, 1200);
      const verdicts = (await page.locator('body').textContent()) ?? '';
      results.push(`${lang} lab: dry run clicked, verdict text present=${/DRY|تجريبي|verdict|قرار/i.test(verdicts)}`);
    }

    // ---- phone widths ---------------------------------------------------
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 820 });
      for (const [name, url] of PAGES.filter((p) => ['overview', 'cases', 'modules', 'settings'].includes(p[0]))) {
        await page.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded' });
        await settle(page, 500);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        results.push(`${lang} ${name} @${width}: hOverflow=${overflow}px`);
      }
    }
    await context.close();
  }
  await browser.close();
  console.log(results.join('\n'));
}

run().catch((e) => {
  console.error('FAILED', e.message);
  console.log(results.join('\n'));
});
