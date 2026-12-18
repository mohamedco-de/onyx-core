import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';

const BASE = process.env.SHOT_BASE ?? 'http://localhost:4020';
const OUT = process.env.SHOT_DIR ?? '/downloads/onyx-shots';
const GUILD = '1180000000000000001';

async function settle(page: Page, ms = 1100): Promise<void> {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(ms);
}

async function main(): Promise<void> {
  fs.mkdirSync(OUT, { recursive: true });
  const browser: Browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-color-profile=srgb', '--font-render-hinting=none'],
  });
  const context = await browser.newContext({
    viewport: { width: 1600, height: 1000 },
    deviceScaleFactor: 2,
    colorScheme: 'dark',
    locale: 'en-GB',
  });
  const page = await context.newPage();
  page.on('console', (message) => {
    if (message.type() === 'error') console.log('[console]', message.text());
  });
  page.on('pageerror', (error) => console.log('[pageerror]', error.message));

  const shots: string[] = [];

  const shot = async (
    name: string,
    url: string,
    options: { full?: boolean; before?: (page: Page) => Promise<void> } = {},
  ): Promise<void> => {
    await page.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    if (options.before) await options.before(page);
    const file = path.join(OUT, `${name}.png`);
    await page.screenshot({ path: file, fullPage: options.full ?? true });
    shots.push(file);
    console.log('shot', name);
  };

  await shot('01-signin', '/', { full: false });
  await shot('09-welcome', `/app/${GUILD}/welcome`);
  await shot('02-overview', `/app/${GUILD}`);
  await shot('03-modules', `/app/${GUILD}/modules`);
  await shot('04-automod', `/app/${GUILD}/automod`);
  await shot('05-cases', `/app/${GUILD}/cases`, {
    full: false,
    before: async (page) => {
      await page.click('[data-open-case]');
      await page.waitForTimeout(600);
    },
  });
  await shot('06-lab', `/app/${GUILD}/lab`, {
    before: async (page) => {
      await page.click('[data-run-scenario="nuke"]');
      await page.waitForSelector('#labResults .feed-item', { timeout: 8000 }).catch(() => undefined);
      await page.waitForTimeout(700);
    },
  });
  await shot('07-admin', '/admin');

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: 'dark' });
  const mobilePage = await mobile.newPage();
  await mobilePage.goto(`${BASE}/app/${GUILD}`, { waitUntil: 'domcontentloaded' });
  await mobilePage.waitForTimeout(1200);
  await mobilePage.screenshot({ path: path.join(OUT, '08-mobile.png'), fullPage: false });
  shots.push(path.join(OUT, '08-mobile.png'));
  console.log('shot 08-mobile');

  await browser.close();
  console.log(JSON.stringify({ shots }, null, 2));
}

main().catch((error: Error) => {
  console.error('screenshot run failed:', error.message);
  process.exit(1);
});
