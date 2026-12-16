'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const out = '/downloads/2m-haggag50';
fs.mkdirSync(out, { recursive: true });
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
  let n = 0;
  for (const card of cards) {
    const txt = await page.evaluate((el) => el.innerText.replace(/\s+/g, ' '), card);
    if (txt.includes('محمد حجاج')) {
      await card.scrollIntoView();
      await new Promise((r) => setTimeout(r, 150));
      n += 1;
      await card.screenshot({ path: `${out}/haggag-${n}.png` });
      console.log('CARD', n, txt.slice(0, 220));
      if (n >= 1) break;
    }
  }
  await page.goto(BASE + '/entries/53', { waitUntil: 'networkidle0' });
  await page.screenshot({ path: out + '/entry-53.png' });
  await page.goto(BASE + '/', { waitUntil: 'networkidle0' });
  await page.screenshot({ path: out + '/home.png' });
  console.log(await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 300)));
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
