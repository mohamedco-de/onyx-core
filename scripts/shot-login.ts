import path from 'node:path';
import { chromium } from 'playwright-core';

const url = process.env.SHOT_URL ?? 'http://localhost:4021/';
const out = process.env.SHOT_OUT ?? '/downloads/onyx-shots/01-signin.png';

async function main(): Promise<void> {
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-color-profile=srgb', '--font-render-hinting=none'],
  });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2, colorScheme: 'dark' });
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.resolve(out), fullPage: false });
  await browser.close();
  console.log('shot', out);
}

main().catch((err: Error) => {
  console.error(err.message);
  process.exit(1);
});
