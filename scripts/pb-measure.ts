import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

process.env.ONYX_DEMO = '1';
process.env.PORT = process.env.PORT ?? '4022';
process.env.BASE_URL = `http://localhost:${process.env.PORT}`;
process.env.DATA_DIR = process.env.DATA_DIR ?? './data-demo';

const GUILD = '1180000000000000001';
const OUT = process.env.SHOT_DIR ?? '/downloads/onyx-nova';
const PAGE_PATH = process.env.PB_PATH ?? `/app/${GUILD}`;
const NAME = process.env.PB_NAME ?? 'pb-ours-dashboard';
const VW = Number(process.env.PB_W ?? 1280);
const VH = Number(process.env.PB_H ?? 720);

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

  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-color-profile=srgb'] });
  const context = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 1, colorScheme: 'dark', locale: 'en-GB', isMobile: VW < 600, hasTouch: VW < 600 });
  const page = await context.newPage();
  await page.goto(`http://localhost:${config.port}/language/${process.env.PB_LANG ?? 'en'}?next=${encodeURIComponent(PAGE_PATH)}`, { waitUntil: 'domcontentloaded' });
  await page.goto(`http://localhost:${config.port}${PAGE_PATH}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);

  const script = `(() => {
    const cs = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return { bg: s.backgroundColor, color: s.color, ff: s.fontFamily, fs: s.fontSize, fw: s.fontWeight, lh: s.lineHeight, ls: s.letterSpacing, r: s.borderRadius, p: s.padding, x: Math.round(r.x), w: Math.round(r.width), h: Math.round(r.height) };
    };
    return {
      body: cs('body'), side: cs('.pb-side'), word: cs('.pb-word b'), navItem: cs('.pb-nav a.pb-item'),
      navSub: cs('.pb-nav a.pb-sub'), group: cs('.pb-group'), top: cs('.pb-top'), gicon: cs('.pb-top .gicon'),
      h1: cs('.pb-top h1'), card: cs('.pb-card'), cardH: cs('.pb-card h2.pb-h'), kv: cs('.pb-kv'),
      label: cs('.pb-label'), input: cs('.pb-select'), btn: cs('.pb-btn.primary'), wrap: cs('.pb-wrap'), body2: cs('.pb-body')
    };
  })()`;
  const data = await page.evaluate(script);
  fs.writeFileSync('/tmp/ours.json', JSON.stringify(data, null, 1));
  await page.screenshot({ path: path.join(OUT, `${NAME}.png`) });
  console.log(JSON.stringify(data));
  await browser.close();
  server.close();
}
main().catch((error) => { console.error(error); process.exit(1); });
