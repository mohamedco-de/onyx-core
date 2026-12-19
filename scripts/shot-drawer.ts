import { chromium } from 'playwright-core';

const BASE = process.env.SHOT_BASE ?? 'http://localhost:4020';
const GUILD = '1180000000000000001';

async function main(): Promise<void> {
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-color-profile=srgb'],
  });
  for (const [name, vp] of [['mobile', { width: 390, height: 844 }], ['short', { width: 1366, height: 640 }]] as const) {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, colorScheme: 'dark' });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/app/${GUILD}/settings`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(900);
    if (name === 'mobile') {
      const btn = await page.$('#menuBtn, .menu-btn');
      if (btn) await btn.click();
      await page.waitForTimeout(1600);
    }
    await page.screenshot({ path: `/downloads/onyx-shots/drawer-${name}.png`, fullPage: false });
    console.log(name, 'ok');
    await ctx.close();
  }
  await browser.close();
}
main();
