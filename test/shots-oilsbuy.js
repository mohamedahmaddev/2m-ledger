'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const out = '/downloads/2m-oils-buy';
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
  await page.setViewport({ width: 390, height: 950, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(BASE + '/entries/54', { waitUntil: 'networkidle0' });
  if ((await page.title()).includes('دخول')) { console.log('NOT SIGNED IN'); await browser.close(); process.exit(1); }
  console.log('ENTRY54', await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 300)));
  await page.screenshot({ path: out + '/purchase-54.png' });
  await page.goto(BASE + '/stock', { waitUntil: 'networkidle0' });
  const cards = await page.$$('section.card');
  let n = 0;
  for (const card of cards) {
    const t = await page.evaluate((el) => el.innerText.replace(/\s+/g, ' '), card);
    if (/^(كاريزما|BMW|زيت بلاتينيوم)/.test(t)) {
      await card.scrollIntoView();
      await new Promise((r) => setTimeout(r, 120));
      n += 1;
      await card.screenshot({ path: `${out}/oil-${n}.png` });
      console.log('OIL', t.slice(0, 140));
      if (n >= 3) break;
    }
  }
  await page.goto(BASE + '/partners', { waitUntil: 'networkidle0' });
  const pc = await page.$$('section.card');
  for (const card of pc) {
    const h2 = await page.evaluate((el) => { const h = el.querySelector('h2'); return h ? h.innerText.trim() : ''; }, card);
    if (h2.includes('حجاج')) {
      const t = await page.evaluate((el) => el.innerText.replace(/\s+/g, ' '), card);
      console.log('HAGGAG', t.slice(0, 260));
      await card.scrollIntoView();
      await new Promise((r) => setTimeout(r, 120));
      await card.screenshot({ path: out + '/haggag.png' });
    }
  }
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
