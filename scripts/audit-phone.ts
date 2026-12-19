import fs from 'node:fs';
import { chromium, type Page } from 'playwright-core';

const BASE = process.env.SHOT_BASE ?? 'http://localhost:4020';
const GUILD = '1180000000000000001';
const OUT = '/downloads/onyx-phone';

const PAGES: Array<[string, string]> = [
  ['01-signin', '/'],
  ['02-picker', '/app'],
  ['03-overview', `/app/${GUILD}`],
  ['04-modules', `/app/${GUILD}/modules`],
  ['05-automod', `/app/${GUILD}/automod`],
  ['06-cases', `/app/${GUILD}/cases`],
  ['07-whitelist', `/app/${GUILD}/whitelist`],
  ['08-lab', `/app/${GUILD}/lab`],
  ['09-settings', `/app/${GUILD}/settings`],
  ['10-admin', '/admin'],
  ['11-welcome', `/app/${GUILD}/welcome`],
];

const audit = () => {
  const vw = window.innerWidth;
  const docOverflow = document.documentElement.scrollWidth - vw;
  const bad: string[] = [];
  const small: string[] = [];
  const all = Array.from(document.querySelectorAll<HTMLElement>('body *'));
  for (const el of all) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    // skip things inside a deliberate horizontal scroller
    let p: HTMLElement | null = el.parentElement;
    let inScroller = false;
    while (p) {
      const pcs = getComputedStyle(p);
      if (/(auto|scroll)/.test(pcs.overflowX) && p.scrollWidth > p.clientWidth + 2) { inScroller = true; break; }
      p = p.parentElement;
    }
    if (!inScroller && (r.right > vw + 1 || r.left < -1)) {
      const tag = el.tagName.toLowerCase();
      const cls = (el.className || '').toString().split(' ').filter(Boolean).slice(0, 2).join('.');
      const txt = (el.textContent || '').trim().slice(0, 30);
      bad.push(`${tag}${cls ? '.' + cls : ''} [${Math.round(r.left)}..${Math.round(r.right)}] "${txt}"`);
    }
    if (el.matches('a, button, summary, input, select') && (r.height < 30 || r.width < 30) && r.width > 0) {
      const txt = (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 20);
      if (!el.closest('.nav')) small.push(`${el.tagName.toLowerCase()} ${Math.round(r.width)}x${Math.round(r.height)} "${txt}"`);
    }
  }
  return { vw, docOverflow, bad: bad.slice(0, 8), badCount: bad.length, small: small.slice(0, 6), smallCount: small.length };
};

async function main(): Promise<void> {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-color-profile=srgb'],
  });
  const report: unknown[] = [];
  for (const width of [390, 360]) {
    const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 2, colorScheme: 'dark', isMobile: true, hasTouch: true });
    const page: Page = await ctx.newPage();
    for (const [name, path] of PAGES) {
      await page.goto(BASE + path, { waitUntil: 'networkidle' }).catch(() => undefined);
      await page.waitForTimeout(700);
      const res = await page.evaluate(audit);
      await page.screenshot({ path: `${OUT}/${name}-${width}.png`, fullPage: false });
      report.push({ width, name, ...res });
    }
    await ctx.close();
  }
  await browser.close();
  for (const row of report as Array<Record<string, unknown>>) {
    const flag = Number(row.docOverflow) > 1 || Number(row.badCount) > 0 ? 'FIX' : 'ok ';
    console.log(`${flag} ${row.width} ${row.name} overflow=${row.docOverflow} offscreen=${row.badCount} ${JSON.stringify(row.bad)} small=${row.smallCount} ${JSON.stringify(row.small)}`);
  }
}
main();
