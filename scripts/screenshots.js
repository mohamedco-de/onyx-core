'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright-core');

const BASE = process.env.SHOT_BASE || 'http://localhost:4020';
const OUT = process.env.SHOT_DIR || '/downloads/onyx-shots';
const GUILD = '1180000000000000001';

async function settle(page, ms = 1100) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(ms);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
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
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log('[console]', msg.text());
  });
  page.on('pageerror', (err) => console.log('[pageerror]', err.message));

  const shots = [];

  async function shot(name, url, { full = true, before } = {}) {
    await page.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    if (before) await before(page);
    const file = path.join(OUT, `${name}.png`);
    await page.screenshot({ path: file, fullPage: full });
    shots.push(file);
    console.log('shot', name);
  }

  await shot('01-signin', '/', { full: false });
  await shot('02-overview', `/app/${GUILD}`);
  await shot('03-modules', `/app/${GUILD}/modules`);
  await shot('04-automod', `/app/${GUILD}/automod`);
  await shot('05-cases', `/app/${GUILD}/cases`, {
    full: false,
    before: async (p) => {
      await p.click('[data-open-case]');
      await p.waitForTimeout(600);
    },
  });
  await shot('06-lab', `/app/${GUILD}/lab`, {
    full: true,
    before: async (p) => {
      await p.click('[data-run-scenario="nuke"]');
      await p.waitForSelector('#labResults .feed-item', { timeout: 8000 }).catch(() => {});
      await p.waitForTimeout(700);
    },
  });
  await shot('07-admin', '/admin');

  // mobile check
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: 'dark' });
  const mpage = await mobile.newPage();
  await mpage.goto(`${BASE}/app/${GUILD}`, { waitUntil: 'domcontentloaded' });
  await mpage.waitForTimeout(1200);
  await mpage.screenshot({ path: path.join(OUT, '08-mobile.png'), fullPage: false });
  shots.push(path.join(OUT, '08-mobile.png'));
  console.log('shot 08-mobile');

  await browser.close();
  console.log(JSON.stringify({ shots }, null, 2));
})().catch((err) => {
  console.error('screenshot run failed:', err.message);
  process.exit(1);
});
