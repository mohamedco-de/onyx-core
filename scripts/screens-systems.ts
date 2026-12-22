import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';

const BASE = process.env.SHOT_BASE ?? 'http://localhost:4020';
const OUT = process.env.SHOT_DIR ?? '/downloads/onyx-shots';
const GUILD = '1180000000000000001';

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

  const shot = async (name: string, url: string, full = true): Promise<void> => {
    await page.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: full });
    console.log('shot', name);
  };

  await shot('p1-activation', `/app/${GUILD}/activation`);
  await shot('p1-economy', `/app/${GUILD}/economy`);
  await shot('p1-moderation', `/app/${GUILD}/moderation`);
  await shot('p2-tickets', `/app/${GUILD}/tickets`);
  await shot('p2-giveaways', `/app/${GUILD}/giveaways`);
  await shot('p3-voice', `/app/${GUILD}/voice`);
  await shot('p4-music', `/app/${GUILD}/music`);

  // Arabic pass
  await page.goto(`${BASE}/language/ar?next=%2Fapp%2F${GUILD}%2Feconomy`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(800);
  await shot('p1-economy-ar', `/app/${GUILD}/economy`);
  await shot('p1-activation-ar', `/app/${GUILD}/activation`);

  await page.goto(`${BASE}/language/en?next=%2Fapp%2F${GUILD}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: 'dark' });
  const mobilePage = await mobile.newPage();
  await mobilePage.goto(`${BASE}/app/${GUILD}/economy`, { waitUntil: 'domcontentloaded' });
  await mobilePage.waitForTimeout(1200);
  await mobilePage.screenshot({ path: path.join(OUT, 'p1-economy-mobile.png') });
  console.log('shot p1-economy-mobile');

  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
