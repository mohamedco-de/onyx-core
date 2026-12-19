import { chromium } from 'playwright-core';
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  for (const w of [390, 360]) {
    const c = await b.newContext({ viewport: { width: w, height: 844 }, deviceScaleFactor: 2, colorScheme: 'dark', isMobile: true, hasTouch: true });
    const p = await c.newPage();
    await p.goto('https://onyx.capy-hub.space/', { waitUntil: 'networkidle' });
    await p.waitForTimeout(900);
    await p.screenshot({ path: `/downloads/onyx-phone/00-signin-${w}.png`, fullPage: false });
    const r = await p.evaluate(() => ({ url: location.href, overflow: document.documentElement.scrollWidth - innerWidth }));
    console.log(w, JSON.stringify(r));
    await c.close();
  }
  await b.close();
})();
