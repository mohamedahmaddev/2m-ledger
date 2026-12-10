'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const base = 'https://2m-ledger.netlify.app';
const out = process.env.OUT || '/downloads/2m-real';
fs.mkdirSync(out, { recursive: true });
const pages = (process.env.PAGES || '/:dashboard,/stats:stats,/partners:partners,/entries:entries').split(',').map((s) => { const [p, n] = s.split(':'); return [n, p]; });
const cookies = fs.readFileSync('/tmp/cj.txt', 'utf8').split('\n')
  .filter((l) => l && (!l.startsWith('#') || l.startsWith('#HttpOnly_')))
  .map((l) => l.split('\t')).filter((p) => p.length >= 7)
  .map((p) => ({ name: p[5], value: p[6], url: base, httpOnly: true, secure: true }));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.setCookie(...cookies);
  for (const [name, p] of pages) {
    await page.goto(base + p, { waitUntil: 'networkidle0' });
    await page.evaluate(() => window.scrollTo(0, 0));
    await new Promise((r) => setTimeout(r, 700));
    await page.screenshot({ path: `${out}/${name}.png` });
    console.log('shot', name);
  }
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
