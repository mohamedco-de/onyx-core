import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser } from 'playwright-core';

process.env.ONYX_DEMO = '1';
process.env.PORT = '4022';
process.env.BASE_URL = 'http://localhost:4022';
process.env.DATA_DIR = './data-demo';

const OUT = process.env.SHOT_DIR ?? '/downloads/onyx-designs';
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
  await new Promise((r) => setTimeout(r, 800));

  fs.mkdirSync(OUT, { recursive: true });
  const browser: Browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-color-profile=srgb', '--font-render-hinting=none'],
  });
  const base = `http://localhost:${config.port}`;

  for (const design of ['a', 'b', 'c']) {
    const desk = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2, colorScheme: 'dark' });
    const page = await desk.newPage();
    await page.goto(`${base}/preview/${design}/economy?guild=${GUILD}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(OUT, `design-${design}.png`), fullPage: true });
    await desk.close();

    const mob = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: 'dark' });
    const mpage = await mob.newPage();
    await mpage.goto(`${base}/preview/${design}/economy?guild=${GUILD}`, { waitUntil: 'networkidle' });
    await mpage.waitForTimeout(900);
    await mpage.screenshot({ path: path.join(OUT, `design-${design}-mobile.png`), fullPage: true });
    await mob.close();
    console.log('shot', design);
  }

  await browser.close();
  server.close();
  store.close();
  systems.close();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
