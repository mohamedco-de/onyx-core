import fs from 'node:fs';
import { chromium, type Browser, type Page } from 'playwright-core';

const BASE = process.env.SHOT_BASE ?? 'http://localhost:4020';
const GUILD = process.env.SHOT_GUILD ?? '1180000000000000001';
const OUT = process.env.SHOT_DIR ?? '/downloads/onyx-lang';

const PAGES: Array<[string, string]> = [
  ['login', '/'],
  ['picker', '/app'],
  ['overview', `/app/${GUILD}`],
  ['modules', `/app/${GUILD}/modules`],
  ['cases', `/app/${GUILD}/cases`],
  ['settings', `/app/${GUILD}/settings`],
];

async function settle(page: Page, ms = 900): Promise<void> {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(ms);
}

async function run(): Promise<void> {
  fs.mkdirSync(OUT, { recursive: true });
  const browser: Browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-color-profile=srgb', '--font-render-hinting=none'],
  });
  for (const lang of ['ar', 'en'] as const) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 980 },
      deviceScaleFactor: 2,
      colorScheme: 'dark',
      locale: lang === 'ar' ? 'ar' : 'en-GB',
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => console.log('[pageerror]', error.message));
    await page.goto(`${BASE}/language/${lang}?next=/app&guild=${GUILD}`, { waitUntil: 'domcontentloaded' });
    await settle(page, 400);
    for (const [name, url] of PAGES) {
      await page.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await page.screenshot({ path: `${OUT}/${name}-${lang}.png` });
      console.log('shot', `${name}-${lang}`);
    }
    // phone widths: the pages that carry the most layout
    await page.setViewportSize({ width: 390, height: 844 });
    for (const [name, url] of [
      ['overview', `/app/${GUILD}`],
      ['cases', `/app/${GUILD}/cases`],
      ['modules', `/app/${GUILD}/modules`],
      ['settings', `/app/${GUILD}/settings`],
    ] as Array<[string, string]>) {
      await page.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await page.screenshot({ path: `${OUT}/${name}-${lang}-390.png` });
      console.log('shot', `${name}-${lang}-390`);
    }
    await page.setViewportSize({ width: 360, height: 800 });
    for (const [name, url] of [['overview', `/app/${GUILD}`], ['cases', `/app/${GUILD}/cases`]] as Array<[string, string]>) {
      await page.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await page.screenshot({ path: `${OUT}/${name}-${lang}-360.png` });
      console.log('shot', `${name}-${lang}-360`);
    }
    await context.close();
  }
  await browser.close();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
