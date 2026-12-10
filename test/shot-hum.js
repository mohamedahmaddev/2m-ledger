'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const out = process.env.OUT || '/downloads/2m-hum-now';
fs.mkdirSync(out, { recursive: true });
const cookies = fs.readFileSync('/tmp/cj2.txt', 'utf8').split('\n')
  .filter((l) => l && !l.startsWith('# ') && l.includes('\t'))
  .map((l) => l.replace(/^#HttpOnly_/, '').split('\t')).filter((p) => p.length >= 7)
  .map((p) => ({ name: p[5], value: p[6], domain: p[0], path: p[2], secure: true, httpOnly: true }));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.setCookie(...cookies);
  await page.goto('https://tarkeeba.alwaysdata.net/ledger/stock', { waitUntil: 'networkidle0' });
  await page.evaluate(async () => { const s = innerHeight * 0.8; for (let y = 0; y < document.body.scrollHeight; y += s) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 90)); } });
  const y = await page.evaluate(() => {
    const names = ['فواحة خشب كمثرى', 'فواحة قطرة', 'فواحة ماشروم'];
    const ys = Array.from(document.querySelectorAll('section.card'))
      .filter((x) => x.querySelector('h2') && names.includes(x.querySelector('h2').textContent.trim()))
      .map((x) => x.getBoundingClientRect().top + scrollY);
    return ys.length ? Math.min(...ys) - 70 : 0;
  });
  for (let i = 0; i < 3; i++) {
    await page.evaluate((yy) => scrollTo(0, yy), y + i * 700);
    await new Promise((r) => setTimeout(r, 450));
    await page.screenshot({ path: `${out}/v${i}.png` });
  }
  console.log('y', Math.round(y));
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
