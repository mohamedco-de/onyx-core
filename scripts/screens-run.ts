import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser } from 'playwright-core';

process.env.ONYX_DEMO = '1';
process.env.PORT = process.env.PORT ?? '4021';
process.env.BASE_URL = `http://localhost:${process.env.PORT}`;
process.env.DATA_DIR = process.env.DATA_DIR ?? './data-demo';

const OUT = process.env.SHOT_DIR ?? '/downloads/onyx-shots';
const GUILD = '1180000000000000001';

async function main(): Promise<void> {
  const { default: config } = await import('../src/config');
  const { Store } = await import('../src/db/store');
  const { SystemsStore } = await import('../src/db/systems');
  const { createServer } = await import('../src/web/server');
  const { seed, seedSystems } = await import('../src/web/demo');

  fs.mkdirSync(config.dataDir, { recursive: true });
  const store = new Store(path.join(config.dataDir, 'demo.json'));
  const systems = new SystemsStore(path.join(config.dataDir, 'demo-systems.json'));
  const demoUser = seed(store);
  seedSystems(systems);
  const app = createServer({ store, systems, bot: null, demoUser });
  const server = app.listen(config.port);
  await new Promise((resolve) => setTimeout(resolve, 800));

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

  const base = `http://localhost:${config.port}`;
  const only = (process.env.SHOT_ONLY ?? '').split(',').map((v) => v.trim()).filter(Boolean);
  const shot = async (name: string, url: string, full = true): Promise<void> => {
    if (only.length && !only.some((key) => name.includes(key))) return;
    await page.goto(`${base}${url}`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await page.waitForTimeout(2600);
    await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: full });
    console.log('shot', name);
  };

  await page.goto(`${base}/language/en?next=%2Fapp%2F${GUILD}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);
  await shot('deck', `/app/${GUILD}/deck`);
  await shot('p0-overview', `/app/${GUILD}`);
  await shot('p0-modules', `/app/${GUILD}/modules`);
  await shot('p0-automod', `/app/${GUILD}/automod`);
  await shot('p1-activation', `/app/${GUILD}/activation`);
  await shot('p1-economy', `/app/${GUILD}/economy`);
  await shot('p1-moderation', `/app/${GUILD}/moderation`);
  await shot('p2-tickets', `/app/${GUILD}/tickets`);
  await shot('p2-giveaways', `/app/${GUILD}/giveaways`);
  await shot('p3-voice', `/app/${GUILD}/voice`);
  await shot('p5-ai', `/app/${GUILD}/ai`);
  await shot('p4-music', `/app/${GUILD}/music`);
  await shot('p6-utility', `/app/${GUILD}/utility`);
  await shot('p6-broadcast', `/app/${GUILD}/broadcast`);

  await page.goto(`${base}/language/ar?next=%2Fapp%2F${GUILD}%2Feconomy`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(700);
  await shot('p1-economy-ar', `/app/${GUILD}/economy`);
  await shot('p1-activation-ar', `/app/${GUILD}/activation`);
  await shot('p6-utility-ar', `/app/${GUILD}/utility`);

  await page.goto(`${base}/language/en?next=%2Fapp%2F${GUILD}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(500);

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: 'dark' });
  const mobilePage = await mobile.newPage();
  await mobilePage.goto(`${base}/app/${GUILD}/economy`, { waitUntil: 'domcontentloaded' });
  await mobilePage.waitForTimeout(1100);
  await mobilePage.screenshot({ path: path.join(OUT, 'p1-economy-mobile.png') });
  console.log('shot p1-economy-mobile');

  await browser.close();
  server.close();
  store.close();
  systems.close();
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
