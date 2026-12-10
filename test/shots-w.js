'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const base = 'https://tarkeeba.alwaysdata.net';
const out = process.env.OUT || '/downloads/2m-widths-prod';
fs.mkdirSync(out, { recursive: true });
const widths = (process.env.W || '360,390').split(',').map(Number);
const pages = (process.env.PAGES || 'entries:/ledger/entries').split(',').map((s) => { const [n, p] = s.split(':'); return [n, p]; });
const cookies = fs.readFileSync('/tmp/cj2.txt', 'utf8').split('\n')
  .filter((l) => l && !l.startsWith('# ') && l.includes('\t'))
  .map((l) => l.replace(/^#HttpOnly_/, '').split('\t'))
  .filter((p) => p.length >= 7)
  .map((p) => ({ name: p[5], value: p[6], domain: p[0], path: p[2], secure: true, httpOnly: true }));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'] });
  for (const w of widths) {
    const page = await browser.newPage();
    await page.setViewport({ width: w, height: 820, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.setCookie(...cookies);
    for (const [name, p] of pages) {
      await page.goto(base + p, { waitUntil: 'networkidle0' });
      await new Promise((r) => setTimeout(r, 700));
      await page.screenshot({ path: `${out}/${name}-${w}.png`, fullPage: true });
      const info = await page.evaluate(() => {
        const a = document.querySelector('a.row-link');
        const r = a && a.getBoundingClientRect();
        const amt = a && a.querySelector('strong').getBoundingClientRect();
        const badge = a && a.querySelector('.kind').getBoundingClientRect();
        return { url: location.pathname, rowH: r && Math.round(r.height), sameLine: amt && Math.abs(amt.top - badge.top) < 22, docW: document.documentElement.scrollWidth, vw: innerWidth, chips: !!document.querySelector('.chips'), text: document.body.innerText.slice(0, 60).replace(/\n/g, ' ') };
      });
      console.log(name, w, JSON.stringify(info));
    }
    await page.close();
  }
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
