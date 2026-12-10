'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const base = 'https://tarkeeba.alwaysdata.net';
const out = '/downloads/2m-widths';
fs.mkdirSync(out, { recursive: true });
const cookies = fs.readFileSync('/tmp/cj.txt', 'utf8').split('\n')
  .filter((l) => l && (!l.startsWith('#') || l.startsWith('#HttpOnly_')))
  .map((l) => l.split('\t')).filter((p) => p.length >= 7)
  .map((p) => ({ name: p[5], value: p[6], url: base, httpOnly: true, secure: true }));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'] });
  for (const w of [360, 390]) {
    const page = await browser.newPage();
    await page.setViewport({ width: w, height: 800, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.setCookie(...cookies);
    await page.goto(base + '/ledger/entries', { waitUntil: 'networkidle0' });
    await page.evaluate(() => window.scrollTo(0, 0));
    await new Promise((r) => setTimeout(r, 600));
    await page.screenshot({ path: `${out}/entries-${w}.png` });
    const info = await page.evaluate(() => {
      const a = document.querySelector('a.row-link');
      const cs = getComputedStyle(a);
      const li = a.closest('li');
      const lcs = getComputedStyle(li);
      return { aDisplay: cs.display, aWidth: a.getBoundingClientRect().width, aFlexDir: cs.flexDirection, aWrap: cs.flexWrap, liDisplay: lcs.display, liWrap: lcs.flexWrap, liW: li.getBoundingClientRect().width, kids: [...a.children].map((k) => k.className + ':' + Math.round(k.getBoundingClientRect().width)), docW: document.documentElement.scrollWidth, vw: innerWidth };
    });
    console.log(w, JSON.stringify(info));
    await page.close();
  }
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
