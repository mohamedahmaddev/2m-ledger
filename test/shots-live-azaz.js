'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const base = 'https://tarkeeba.alwaysdata.net';
const out = process.env.OUT || '/downloads/2m-azaz-live';
fs.mkdirSync(out, { recursive: true });
const cookies = fs.readFileSync('/tmp/cj2.txt', 'utf8').split('\n')
  .filter((l) => l && !l.startsWith('# ') && l.includes('\t'))
  .map((l) => l.replace(/^#HttpOnly_/, '').split('\t'))
  .filter((p) => p.length >= 7)
  .map((p) => ({ name: p[5], value: p[6], domain: p[0], path: p[2], secure: true, httpOnly: true }));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.setCookie(...cookies);
  for (const [name, p] of [['azaz', '/ledger/azaz'], ['stock', '/ledger/stock']]) {
    await page.goto(base + p, { waitUntil: 'networkidle0' });
    // scroll through so lazy images load
    await page.evaluate(async () => {
      const step = window.innerHeight * 0.8;
      for (let y = 0; y < document.body.scrollHeight; y += step) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); }
      window.scrollTo(0, 0);
    });
    await new Promise((r) => setTimeout(r, 1200));
    const info = await page.evaluate(() => ({
      status: document.title,
      imgs: document.images.length,
      broken: Array.from(document.images).filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.currentSrc || i.src),
      w: document.documentElement.scrollWidth,
    }));
    console.log(name, JSON.stringify({ title: info.status, imgs: info.imgs, broken: info.broken.length, brokenUrls: info.broken.slice(0, 3), w: info.w }));
    await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
  }
  await page.goto(base + '/ledger/azaz', { waitUntil: 'networkidle0' });
  await page.evaluate(() => { location.hash = '#ready-8'; });
  await new Promise((r) => setTimeout(r, 800));
  await page.screenshot({ path: `${out}/lightbox.png` });
  console.log('lightbox', await page.evaluate(() => !!document.querySelector('.lb:target')));
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
