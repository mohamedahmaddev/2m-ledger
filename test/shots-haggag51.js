'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const out = '/downloads/2m-haggag50';
const BASE = 'https://tarkeeba.alwaysdata.net/ledger';
function readCookies(file) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const cookies = [];
  for (const line of lines) {
    if (!line) continue;
    const isHttpOnly = line.startsWith('#HttpOnly_');
    if (line.startsWith('#') && !isHttpOnly) continue;
    const parts = (isHttpOnly ? line.slice('#HttpOnly_'.length) : line).split('\t');
    if (parts.length < 7) continue;
    const [domain, , cpath, secure, expires, name, value] = parts;
    cookies.push({ domain, path: cpath, secure: secure === 'TRUE', httpOnly: true, expires: Number(expires) || -1, name, value });
  }
  return cookies;
}
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.setCookie(...readCookies('/tmp/cj2.txt'));
  await page.setViewport({ width: 390, height: 1000, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(BASE + '/partners', { waitUntil: 'networkidle0' });
  const cards = await page.$$('section.card');
  for (const card of cards) {
    const h2 = await page.evaluate((el) => { const h = el.querySelector('h2'); return h ? h.innerText.trim() : ''; }, card);
    if (h2.includes('حجاج')) {
      await card.scrollIntoView();
      await new Promise((r) => setTimeout(r, 150));
      await card.screenshot({ path: out + '/haggag-card.png' });
      const txt = await page.evaluate((el) => el.innerText.replace(/\s+/g, ' '), card);
      console.log('H2', h2, '|', txt.slice(0, 300));
    }
  }
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
