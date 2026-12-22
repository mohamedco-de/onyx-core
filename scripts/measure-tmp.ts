import { chromium } from 'playwright-core';
import path from 'node:path';
process.env.ONYX_DEMO = '1';
process.env.PORT = '4031';
process.env.BASE_URL = 'http://localhost:4031';
process.env.DATA_DIR = './data-demo';
(async () => {
  const { Store } = await import('../src/db/store');
  const { SystemsStore } = await import('../src/db/systems');
  const { createServer } = await import('../src/web/server');
  const { seed, seedSystems } = await import('../src/web/demo');
  const config = (await import('../src/config')).default;
  const store = new Store(path.join(config.dataDir, 'demo.json'));
  const systems = new SystemsStore(path.join(config.dataDir, 'demo-systems.json'));
  const demoUser = seed(store);
  seedSystems(systems);
  const app = createServer({ store, systems, bot: null, demoUser });
  const server = app.listen(config.port);
  await new Promise((r) => setTimeout(r, 800));
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto('http://localhost:4031/app/1180000000000000001/activation', { waitUntil: 'load' });
  const info = await page.evaluate(() => {
    const b = document.querySelector('.stage-tile b') as HTMLElement | null;
    const tile = document.querySelector('.stage-tile') as HTMLElement | null;
    if (!b || !tile) return null;
    const cb = getComputedStyle(b);
    const ct = getComputedStyle(tile);
    return {
      text: b.textContent,
      b: { h: b.clientHeight, scroll: b.scrollHeight, line: cb.lineHeight, font: cb.fontFamily, size: cb.fontSize, overflow: cb.overflow, rect: b.getBoundingClientRect().toJSON() },
      tile: { h: tile.clientHeight, overflow: ct.overflow, pad: ct.padding, rect: tile.getBoundingClientRect().toJSON(), mask: ct.maskImage, clip: ct.clipPath },
    };
  });
  console.log(JSON.stringify(info, null, 2));
  await browser.close();
  server.close();
  process.exit(0);
})();
