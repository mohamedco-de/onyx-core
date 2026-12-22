import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

process.env.ONYX_DEMO = '1';
process.env.PORT = process.env.PORT ?? '4024';
process.env.BASE_URL = `http://localhost:${process.env.PORT}`;
process.env.DATA_DIR = process.env.DATA_DIR ?? './data-demo-persist';

const GUILD = '1180000000000000001';
const OUT = process.env.SHOT_DIR ?? '/downloads/onyx-nova';

async function main(): Promise<void> {
  const { default: config } = await import('../src/config');
  const { Store } = await import('../src/db/store');
  const { SystemsStore } = await import('../src/db/systems');
  const { createServer } = await import('../src/web/server');
  const { seed, seedSystems } = await import('../src/web/demo');

  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.rmSync(path.join(config.dataDir, 'persist.json'), { force: true });
  const store = new Store(path.join(config.dataDir, 'persist.json'));
  const systems = new SystemsStore(path.join(config.dataDir, 'persist-systems.json'));
  const demoUser = seed(store);
  seedSystems(systems);
  const app = createServer({ store, systems, bot: null, demoUser });
  const server = app.listen(config.port);
  await new Promise((r) => setTimeout(r, 800));

  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-color-profile=srgb'],
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, colorScheme: 'dark', locale: 'en-GB' });
  const page = await context.newPage();
  const url = `http://localhost:${config.port}/app/${GUILD}/m/antinuke`;
  await page.goto(`http://localhost:${config.port}/language/en?next=${encodeURIComponent(`/app/${GUILD}/m/antinuke`)}`, { waitUntil: 'domcontentloaded' });
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);

  const read = () => page.evaluate(() => ({
    dry: (document.querySelector('input[data-key="options.dryRun"]') as HTMLInputElement | null)?.checked,
    cooldown: (document.querySelector('input[data-key="options.cooldownMs"]') as HTMLInputElement | null)?.value,
    retention: (document.querySelector('input[data-key="options.logRetentionDays"]') as HTMLInputElement | null)?.value,
  }));

  const before = await read();
  console.log('before:', JSON.stringify(before));
  const want = { dry: !before.dry, cooldown: '90', retention: '7' };
  await page.screenshot({ path: path.join(OUT, 'persist-1-before.png') });

  // change three options through the real controls, then press Save
  await page.click('input[data-key="options.dryRun"]');
  await page.fill('input[data-key="options.cooldownMs"]', '90');
  await page.fill('input[data-key="options.logRetentionDays"]', '7');
  await page.click('[data-module-save="antinuke"]');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT, 'persist-2-saved.png') });
  console.log('stored:', JSON.stringify(store.getGuild(GUILD)!.modules.antinuke.options));

  // full reload: whatever shows now came back from the server
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  const after = await read();
  console.log('after reload:', JSON.stringify(after));
  await page.screenshot({ path: path.join(OUT, 'persist-3-reload.png') });

  const ok = after.dry === want.dry && after.cooldown === want.cooldown && after.retention === want.retention;
  console.log(ok ? 'PERSIST OK' : 'PERSIST FAILED');

  await browser.close();
  server.close();
}

void main();
